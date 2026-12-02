-- ============================================================
-- Uji migrasi 0114 (halaman lacak: isi publik disaring, masa aktif link, kelengkapan, rute; L-77)
-- di PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0114_track_public_view.sql scripts/simulasi/uji-0114.sql
--
-- Pemanggil publik diuji sebagai peran `anon` (tanpa JWT). Tanggal dihitung WIB dan semua tanda
-- waktu uji diletakkan pukul 12.00 WIB, jauh dari pergantian hari. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0114 LULUS
-- ============================================================

begin;

\i /tmp/0114_track_public_view.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Tanggal WIB hari ini dikurangi n hari; tanda waktu pukul 12.00 WIB pada tanggal itu.
create function uji_hari(n int) returns date language sql stable as $$
  select (now() at time zone 'Asia/Jakarta')::date - n $$;
create function uji_siang(n int) returns timestamptz language sql stable as $$
  select (uji_hari(n)::timestamp + interval '12 hours') at time zone 'Asia/Jakarta' $$;

-- Satu entri riwayat seperti yang ditulis aplikasi.
create function uji_h(p_status text, p_by text, p_note text, p_internal boolean, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql as $$
  select jsonb_build_object('at', uji_siang(5), 'status', p_status, 'by', 'u-' || p_by,
    'byName', p_by, 'note', p_note, 'internal', p_internal) || p_extra $$;

create table uji_kode (nama text primary key, kode text not null, id uuid not null);
grant select on uji_kode to anon, authenticated;

create function uji_tiket(
  p_nama text, p_status text, p_picked boolean, p_picked_at timestamptz,
  p_ws date, p_wp date, p_parts jsonb, p_history jsonb
) returns void language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_kode text;
begin
  insert into services (id, org_id, service_no, device, category, customer_name, customer_phone, status,
                        accessories, picked_up, picked_up_at, warranty_service_until, warranty_parts_until,
                        spareparts, history)
  values (v_id, current_setting('uji.org')::uuid, 'U14-' || p_nama, 'Laptop ' || p_nama, 'Laptop', 'Rahasia ' || p_nama,
          '081200000000', p_status::service_status, 'Charger, tas', p_picked, p_picked_at, p_ws, p_wp,
          p_parts, p_history);
  select track_code into v_kode from service_tracking_ensure(current_setting('uji.org')::uuid, v_id);
  insert into uji_kode values (p_nama, v_kode, v_id);
end $$;

create function uji_nilai(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare
  v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- Berjalan sebagai pemanggil: apakah pernyataan ditolak, dan (bila ditolak) pesannya memuat potongan.
create function uji_tolak(p_nama text, p_sql text, p_pesan text)
returns void language plpgsql as $$
declare
  v_msg text := null;
begin
  begin
    execute p_sql;
  exception when others then
    v_msg := sqlerrm;
  end;
  assert v_msg is not null, format('%s: seharusnya ditolak', p_nama);
  assert v_msg like '%' || p_pesan || '%', format('%s: pesan "%s" tidak memuat "%s"', p_nama, v_msg, p_pesan);
  raise notice 'ok  %', p_nama;
end $$;

grant execute on function uji_nilai(text, text, text) to anon, authenticated;
grant execute on function uji_tolak(text, text, text) to anon, authenticated;
grant execute on function uji_hari(int) to anon, authenticated;

-- Isi toko untuk halaman: nomor WA, alamat, catatan, teks privasi (dengan spasi di tepi).
update organizations
   set phone = '082118218747', address = 'Jl. Ibu Ganirah No. 115, Cimahi',
       settings = coalesce(settings, '{}'::jsonb) || '{"publicNote":"Buka 09.00","privacyNotice":"  Data dipakai untuk servis saja.  "}'::jsonb;

-- ---------- Tiket uji ----------
-- A: sedang dikerjakan; riwayat penuh yang tidak boleh keluar apa adanya.
select uji_tiket('A', 'selesai', false, null, null, null, '[]'::jsonb, jsonb_build_array(
  uji_h('diterima', 'Sari Dewi', 'Unit diterima', false, '{"terms":{"version":"2026-01-01","extra":"Bawa nota"}}'),
  uji_h('edit', 'Sari Dewi', 'Klaim garansi dibuka -> NS-0099', false),
  uji_h('pengerjaan', 'Rizal Pratama', 'Ganti SSD 256GB, install ulang Windows', false),
  uji_h('edit', 'Sari Dewi', 'Dimundurkan dari selesai ke pengerjaan: salah tahap', true, '{"reason":"salah tahap"}'),
  uji_h('selesai', 'Rizal Pratama', 'Ganti SSD 256GB · Part terpakai: SSD', false),
  uji_h('edit', 'Sari Dewi', 'Barang diambil pelanggan', false),
  uji_h('edit', 'Sari Dewi', 'Tanda ambil dibatalkan', false)));

-- Diambil: batas hari terakhir dan sesudahnya, garansi jasa, garansi sparepart, garansi sebelum Diambil.
select uji_tiket('B1', 'selesai', true, uji_siang(29), null, null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B2', 'selesai', true, uji_siang(30), null, null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B3', 'selesai', true, uji_siang(31), null, null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B4', 'selesai', true, uji_siang(100), uji_hari(20), null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B5', 'selesai', true, uji_siang(100), uji_hari(50), uji_hari(31), '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B6', 'selesai', true, uji_siang(100), uji_hari(50), null,
  jsonb_build_array(jsonb_build_object('name', 'LCD', 'warrantyDays', 90, 'warrantyUntil', uji_hari(5)::text)), '[]'::jsonb);
select uji_tiket('B7', 'selesai', true, uji_siang(10), uji_hari(60), null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('B8', 'selesai', true, uji_siang(100), null, null,
  jsonb_build_array(jsonb_build_object('name', 'Baterai', 'warrantyDays', 30, 'warrantyUntil', uji_hari(31)::text)), '[]'::jsonb);

-- Dibatalkan: dalam 30 hari, lewat 30 hari, dan dikembalikan baru-baru ini sesudah dibatalkan lama.
select uji_tiket('C1', 'batal', false, null, null, null, '[]'::jsonb, jsonb_build_array(
  uji_h('diterima', 'Sari Dewi', 'Unit diterima', false),
  jsonb_build_object('at', uji_siang(30), 'status', 'batal', 'by', 'u-s', 'byName', 'Sari Dewi',
    'note', 'Pelanggan tidak jadi, biaya cek Rp50.000 ditahan', 'internal', false, 'refund', 50000)));
select uji_tiket('C2', 'batal', false, null, null, null, '[]'::jsonb, jsonb_build_array(
  jsonb_build_object('at', uji_siang(31), 'status', 'batal', 'by', 'u-s', 'byName', 'Sari Dewi',
    'note', 'Pelanggan tidak jadi', 'internal', false, 'refund', 0)));
select uji_tiket('C3', 'batal', true, uji_siang(5), null, null, '[]'::jsonb, jsonb_build_array(
  jsonb_build_object('at', uji_siang(40), 'status', 'batal', 'by', 'u-s', 'byName', 'Sari Dewi',
    'note', 'Pelanggan tidak jadi', 'internal', false, 'refund', 0)));

-- Belum Diambil dan lama: selalu aktif. Lalu satu tiket yang dihapus.
select uji_tiket('D1', 'diagnosa', false, null, null, null, '[]'::jsonb, '[]'::jsonb);
select uji_tiket('D2', 'selesai', false, null, null, null, '[]'::jsonb, '[]'::jsonb);
update services set created_at = now() - interval '400 days' where service_no = 'U14-D1';
select uji_tiket('E1', 'selesai', false, null, null, null, '[]'::jsonb, '[]'::jsonb);
update services set deleted_at = now() where service_no = 'U14-E1';

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

-- ---------- Masa aktif ----------
select uji_nilai('Belum Diambil: aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'A')))::text$q$, 'true');
select uji_nilai('Belum Diambil dan tiket lama: aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'D1')))::text$q$, 'true');
select uji_nilai('Diambil 29 hari lalu tanpa garansi: aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B1')))::text$q$, 'true');
select uji_nilai('Diambil 30 hari lalu: hari terakhir masih aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B2')))::text$q$, 'true');
select uji_nilai('Diambil 31 hari lalu tanpa garansi: tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B3')))::text$q$, 'false');
select uji_nilai('Garansi jasa berakhir 20 hari lalu: aktif (30 hari sesudah garansi)', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B4')))::text$q$, 'true');
select uji_nilai('Garansi sparepart berakhir 31 hari lalu (terpanjang): tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B5')))::text$q$, 'false');
select uji_nilai('Garansi satu part berakhir 5 hari lalu (terpanjang): aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B6')))::text$q$, 'true');
select uji_nilai('Garansi habis 60 hari lalu, Diambil 10 hari lalu: aktif (30 hari dari Diambil, P27.3)', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B7')))::text$q$, 'true');
select uji_nilai('Garansi part habis 31 hari lalu, Diambil 100 hari lalu: tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'B8')))::text$q$, 'false');
select uji_nilai('Dibatalkan 30 hari lalu: masih aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'C1')))::text$q$, 'true');
select uji_nilai('Dibatalkan 31 hari lalu: tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'C2')))::text$q$, 'false');
select uji_nilai('Dibatalkan 40 hari lalu, dikembalikan 5 hari lalu: tetap 30 hari dari batal, tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'C3')))::text$q$, 'false');
select uji_nilai('Tiket dihapus: tidak aktif', $q$select (select active from track_service_by_code((select kode from uji_kode where nama = 'E1')))::text$q$, 'false');

-- ---------- Jawaban "tidak aktif" seragam, tanpa data tiket ----------
select uji_nilai('Kode tak terdaftar: satu baris tidak aktif', $q$select count(*) || ',' || bool_and(not active) from track_service_by_code('ZZZZZZZZZZ')$q$, '1,true');
select uji_nilai('Kode salah bentuk: satu baris tidak aktif', $q$select count(*) || ',' || bool_and(not active) from track_service_by_code('abc')$q$, '1,true');
select uji_nilai('Kode kosong (null): satu baris tidak aktif', $q$select count(*) || ',' || bool_and(not active) from track_service_by_code(null)$q$, '1,true');
select uji_nilai('Baris tidak aktif memuat nama dan nomor WA toko', $q$select org_name || ',' || org_phone from track_service_by_code('ZZZZZZZZZZ')$q$, 'Nuara Service,082118218747');
select uji_nilai('Baris tidak aktif tidak memuat data tiket (kedaluwarsa)', $q$select (service_no is null and device is null and status is null and public_history is null and accessories is null and org_address is null and org_lat is null)::text from track_service_by_code((select kode from uji_kode where nama = 'B3'))$q$, 'true');
select uji_nilai('Tiket terhapus dijawab sama dengan kode tak terdaftar', $q$select (service_no is null and device is null and org_name = 'Nuara Service')::text from track_service_by_code((select kode from uji_kode where nama = 'E1'))$q$, 'true');

-- ---------- Isi publik tiket aktif ----------
select uji_nilai('Nomor, perangkat, kelengkapan, nomor WA dan catatan toko tampil', $q$select service_no || '|' || device || '|' || accessories || '|' || org_phone || '|' || org_public_note from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'U14-A|Laptop A|Charger, tas|082118218747|Buka 09.00');
select uji_nilai('Teks privasi dipangkas dan tampil', $q$select org_privacy_notice from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'Data dipakai untuk servis saja.');
select uji_nilai('Riwayat: entri internal dan "Diperbarui" tanpa arti dibuang (5 dari 7 entri tersisa)', $q$select jsonb_array_length(public_history)::text from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, '5');
select uji_nilai('Riwayat: urutan tahap tetap', $q$select (select string_agg(e ->> 'status', ',') from jsonb_array_elements(public_history) e) from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'diterima,pengerjaan,selesai,edit,edit');
select uji_nilai('Riwayat: tanpa nama staf, id staf, refund, alasan, atau flag internal', $q$select count(*)::text from track_service_by_code((select kode from uji_kode where nama = 'A')) r, jsonb_array_elements(r.public_history) e where e ? 'byName' or e ? 'by' or e ? 'refund' or e ? 'reason' or e ? 'internal'$q$, '0');
select uji_nilai('Riwayat: catatan penanganan dan nama staf tidak ada di JSON', $q$select (public_history::text like '%Ganti SSD%' or public_history::text like '%Rizal%' or public_history::text like '%Sari%' or public_history::text like '%Klaim garansi%')::text from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'false');
select uji_nilai('Riwayat: penanda ambil dan batal-ambil tetap membawa catatannya', $q$select (select string_agg(e ->> 'note', '|') from jsonb_array_elements(public_history) e where e ? 'note') from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'Barang diambil pelanggan|Tanda ambil dibatalkan');
select uji_nilai('Riwayat: S&K di entri diterima tetap utuh', $q$select public_history -> 0 -> 'terms' ->> 'extra' from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'Bawa nota');
select uji_nilai('Riwayat: tiap entri memuat waktu', $q$select count(*)::text from track_service_by_code((select kode from uji_kode where nama = 'A')) r, jsonb_array_elements(r.public_history) e where e ->> 'at' is null$q$, '0');
select uji_nilai('Tiket batal: tahap dan waktu tampil, alasan, biaya cek, dan DP tidak', $q$select (public_history::text like '%batal%' and public_history::text not like '%biaya cek%' and public_history::text not like '%50000%' and public_history::text not like '%refund%' and public_history::text not like '%Sari%')::text from track_service_by_code((select kode from uji_kode where nama = 'C1'))$q$, 'true');
select uji_nilai('Nama dan nomor pelanggan tidak ada di hasil', $q$select (r::text like '%Rahasia%' or r::text like '%081200000000%')::text from track_service_by_code((select kode from uji_kode where nama = 'A')) r$q$, 'false');
select uji_nilai('Tanpa titik di outlet mana pun: koordinat kosong', $q$select (org_lat is null and org_lng is null)::text from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'true');

-- ---------- Alamat nomor (nota lama) ----------
-- [hanya-saat-migrasi] alamat nomor urut (track_service) ditutup 0118 (P31.2); dibuktikan uji-0118
select uji_nilai('Nomor: tiket aktif tampil dengan bentuk yang sama', $q$select service_no || '|' || active::text || '|' || jsonb_array_length(public_history)::text from track_service(current_setting('uji.org')::uuid, 'u14-a')$q$, 'U14-A|true|5');
select uji_nilai('Nomor: nomor tak ada: nol baris (tetap "Nomor ... tidak ditemukan")', $q$select count(*)::text from track_service(current_setting('uji.org')::uuid, 'U14-TIDAKADA')$q$, '0');
select uji_nilai('Nomor: tiket lewat masa aktif: baris tidak aktif tanpa data tiket', $q$select active::text || '|' || coalesce(service_no, 'kosong') || '|' || org_phone from track_service(current_setting('uji.org')::uuid, 'U14-B3')$q$, 'false|kosong|082118218747');
select uji_nilai('Nomor: tiket terhapus: nol baris', $q$select count(*)::text from track_service(current_setting('uji.org')::uuid, 'U14-E1')$q$, '0');
select uji_nilai('Nomor: riwayat juga tanpa nama staf dan catatan', $q$select (public_history::text like '%Rizal%' or public_history::text like '%Ganti SSD%')::text from track_service(current_setting('uji.org')::uuid, 'U14-A')$q$, 'false');
-- [/hanya-saat-migrasi]

-- ---------- Hak akses ----------
select uji_tolak('Pembentuk hasil internal tertutup bagi anon', $q$select * from track_public_row(current_setting('uji.org')::uuid, (select id from uji_kode where nama = 'A'))$q$, 'permission denied');

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- Titik workshop: outlet tiket didahulukan, lalu outlet utama ----------
-- Toko uji dari satu-toko.sql belum punya baris outlet; aplikasi membuat outlet utama saat penyiapan.
insert into outlets (org_id, name, address, is_primary)
select current_setting('uji.org')::uuid, 'Workshop', '', true
 where not exists (select 1 from outlets where org_id = current_setting('uji.org')::uuid and is_primary);
update outlets set lat = -6.9, lng = 107.5 where org_id = current_setting('uji.org')::uuid and is_primary;
do $$ begin assert (select count(*) from outlets where org_id = current_setting('uji.org')::uuid and is_primary) = 1, 'harus ada satu outlet utama'; end $$;
insert into outlets (id, org_id, name, address, is_primary, lat, lng)
values ('d0000000-0000-4000-8000-0000000000d1', current_setting('uji.org')::uuid, 'Cabang', '', false, -6.5, 107.1);
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select uji_nilai('Titik outlet utama tampil bila tiket tak punya outlet', $q$select org_lat || ',' || org_lng from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, '-6.9,107.5');
reset role;
select set_config('request.jwt.claims', '', true);
update services set outlet_id = 'd0000000-0000-4000-8000-0000000000d1' where service_no = 'U14-A';
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select uji_nilai('Outlet tiket yang punya titik didahulukan', $q$select org_lat || ',' || org_lng from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, '-6.5,107.1');
reset role;
select set_config('request.jwt.claims', '', true);
update outlets set lat = null, lng = null where id = 'd0000000-0000-4000-8000-0000000000d1';
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select uji_nilai('Outlet tiket tanpa titik: jatuh ke outlet utama', $q$select org_lat || ',' || org_lng from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, '-6.9,107.5');

-- ---------- Dua organisasi: tidak ada "toko tunggal" untuk dijawab ----------
reset role;
select set_config('request.jwt.claims', '', true);
insert into organizations (name) values ('Toko Kedua');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select uji_nilai('Lebih dari satu organisasi: kode tak terdaftar dijawab nol baris', $q$select count(*)::text from track_service_by_code('ZZZZZZZZZZ')$q$, '0');
select uji_nilai('Lebih dari satu organisasi: tiket nyata tetap terjawab', $q$select active::text from track_service_by_code((select kode from uji_kode where nama = 'A'))$q$, 'true');

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin raise notice 'UJI 0114 LULUS'; end $$;
rollback;
