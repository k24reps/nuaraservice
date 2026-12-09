-- ============================================================
-- Uji migrasi 0120 (alasan batal sebagai kolom, L-86) di PostgreSQL lokal. Satu
-- transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0120_service_cancel_reason.sql scripts/simulasi/uji-0120.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal
-- 3333. Contoh: iPhone 12 milik Bu Rina dibatalkan dengan alasan "Part layar
-- tidak tersedia". Daftar Servis membaca kolom `cancel_reason`, bukan riwayat.
-- Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0120 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Keadaan SEBELUM migrasi: dua tiket lama sudah Batal dan alasannya hanya ada di riwayat.
-- NS-0001: alasan nyata plus part terpakai. NS-0002: catatannya hanya label tahap.
update services set status = 'batal',
  history = jsonb_build_array(
    jsonb_build_object('at', now(), 'status', 'pengerjaan', 'by', '', 'byName', 'Uji', 'note', 'Pengerjaan', 'internal', false),
    jsonb_build_object('at', now(), 'status', 'batal', 'by', '', 'byName', 'Uji', 'note', 'Part layar tidak tersedia · Part terpakai: LCD A54', 'internal', false, 'refund', 0))
where service_no = 'NS-0001';
update services set status = 'batal',
  history = jsonb_build_array(
    jsonb_build_object('at', now(), 'status', 'batal', 'by', '', 'byName', 'Uji', 'note', 'Dibatalkan', 'internal', false, 'refund', 0))
where service_no = 'NS-0002';

\i /tmp/0120_service_cancel_reason.sql

create function uji_coba(p_nama text, p_uid text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare
  v_ok boolean := true;
  v_msg text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  begin
    execute p_sql;
  exception when others then
    v_ok := false;
    v_msg := sqlerrm;
  end;
  assert v_ok = p_ok, format('%s: harapan %s, hasil %s (%s)', p_nama, p_ok, v_ok, v_msg);
  if p_pesan is not null then
    assert v_msg like '%' || p_pesan || '%', format('%s: pesan "%s" tidak memuat "%s"', p_nama, v_msg, p_pesan);
  end if;
  raise notice 'ok  %', p_nama;
end $$;

-- Satu nilai teks, dibaca tanpa identitas (superuser), supaya RLS tak menyembunyikan barisnya.
create function uji_teks(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- ---------- B. fungsi penurun (satu-satunya sumber aturan) ----------
select uji_teks('Catatan Batal terakhir yang dipakai',
  $q$select service_cancel_reason('[{"status":"batal","note":"Pertama"},{"status":"edit","note":"Dikembalikan"},{"status":"batal","note":"Kedua"}]'::jsonb)$q$, 'Kedua');
select uji_teks('Spasi di tepi dibuang',
  $q$select service_cancel_reason('[{"status":"batal","note":"  Pelanggan tidak jadi  "}]'::jsonb)$q$, 'Pelanggan tidak jadi');
select uji_teks('Catatan hanya label tahap: kosong',
  $q$select service_cancel_reason('[{"status":"batal","note":"Dibatalkan"}]'::jsonb)$q$, '');
select uji_teks('Catatan kosong: kosong',
  $q$select service_cancel_reason('[{"status":"batal","note":"   "},{"status":"batal"}]'::jsonb)$q$, '');
select uji_teks('Entri Batal terakhir kosong mengalahkan yang lama (sama dengan cancelReason di klien)',
  $q$select service_cancel_reason('[{"status":"batal","note":"Lama"},{"status":"batal","note":"Dibatalkan"}]'::jsonb)$q$, '');
select uji_teks('Tanpa entri Batal: kosong',
  $q$select service_cancel_reason('[{"status":"pengerjaan","note":"Pengerjaan"}]'::jsonb)$q$, '');
select uji_teks('Riwayat kosong, null, atau bukan larik: kosong',
  $q$select concat(service_cancel_reason('[]'::jsonb), service_cancel_reason(null), service_cancel_reason('{"a":1}'::jsonb))$q$, '');

-- ---------- D. tiket Batal yang sudah ada diisi ----------
-- [hanya-saat-migrasi] pengisian data lama saat 0120 dipasang
select uji_teks('NS-0001 (alasan + part terpakai) terisi dari riwayat',
  $q$select cancel_reason from services where service_no = 'NS-0001'$q$, 'Part layar tidak tersedia · Part terpakai: LCD A54');
select uji_teks('NS-0002 (catatan hanya label) tetap kosong',
  $q$select cancel_reason from services where service_no = 'NS-0002'$q$, '');
select uji_teks('Tiket yang belum Batal tetap kosong',
  $q$select cancel_reason from services where service_no = 'NS-0003'$q$, '');
-- [/hanya-saat-migrasi]

-- ---------- C. trigger: nilai diturunkan server ----------
set local role authenticated;

-- Jalur cloud: pembatalan lewat RPC cancel_service (history dikirim klien).
select uji_coba('Admin Sari membatalkan NS-0003 lewat cancel_service', '22222222-2222-4222-8222-222222222222',
  $q$select cancel_service(current_setting('uji.org')::uuid, '50000000-0000-4000-8000-000000000003',
       coalesce((select history from services where id = '50000000-0000-4000-8000-000000000003'), '[]'::jsonb)
         || jsonb_build_array(jsonb_build_object('at', now(), 'status', 'batal', 'by', '', 'byName', 'Sari Dewi',
              'note', 'Pelanggan tidak jadi', 'internal', false, 'refund', 0)),
       null, 0, null, '{}'::int[], 0, null)$q$, true);
reset role;
select uji_teks('Alasan batal terisi dari riwayat yang dikirim RPC',
  $q$select cancel_reason from services where service_no = 'NS-0003'$q$, 'Pelanggan tidak jadi');
select uji_teks('Statusnya Batal',
  $q$select status from services where service_no = 'NS-0003'$q$, 'batal');
set local role authenticated;

-- Pemalsuan lewat REST: setelah Batal nilainya tak berubah.
select uji_coba('Admin menulis cancel_reason langsung di tiket Batal', '22222222-2222-4222-8222-222222222222',
  $q$update services set cancel_reason = 'Palsu' where service_no = 'NS-0003'$q$, true);
reset role;
select uji_teks('...nilai tetap yang diturunkan dari riwayat',
  $q$select cancel_reason from services where service_no = 'NS-0003'$q$, 'Pelanggan tidak jadi');
set local role authenticated;

-- Tiket belum Batal: kolom selalu kosong, baik saat dibuat maupun diubah.
select uji_coba('Admin membuat tiket dengan cancel_reason terisi', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, status, cancel_reason)
     values ('d2000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U20-1', 'iPhone 12', 'Bu Rina', 'diterima', 'Palsu')$q$, true);
reset role;
select uji_teks('...tiket baru tetap kosong',
  $q$select cancel_reason from services where id = 'd2000000-0000-4000-8000-000000000001'$q$, '');
set local role authenticated;
select uji_coba('Admin mengisi cancel_reason di tiket yang masih berjalan', '22222222-2222-4222-8222-222222222222',
  $q$update services set cancel_reason = 'Palsu' where id = 'd2000000-0000-4000-8000-000000000001'$q$, true);
reset role;
select uji_teks('...tetap kosong',
  $q$select cancel_reason from services where id = 'd2000000-0000-4000-8000-000000000001'$q$, '');
set local role authenticated;

-- Catatan hanya label tahap (pembatal tak menulis alasan): kolom kosong, daftar tak menampilkan apa pun.
select uji_coba('Admin membatalkan iPhone 12 tanpa alasan tertulis', '22222222-2222-4222-8222-222222222222',
  $q$select cancel_service(current_setting('uji.org')::uuid, 'd2000000-0000-4000-8000-000000000001',
       coalesce((select history from services where id = 'd2000000-0000-4000-8000-000000000001'), '[]'::jsonb)
         || jsonb_build_array(jsonb_build_object('at', now(), 'status', 'batal', 'by', '', 'byName', 'Sari Dewi',
              'note', 'Dibatalkan', 'internal', false, 'refund', 0)),
       null, 0, null, '{}'::int[], 0, null)$q$, true);
reset role;
select uji_teks('...cancel_reason kosong',
  $q$select cancel_reason from services where id = 'd2000000-0000-4000-8000-000000000001'$q$, '');
select uji_teks('...statusnya Batal',
  $q$select status from services where id = 'd2000000-0000-4000-8000-000000000001'$q$, 'batal');

-- Tanpa JWT (service_role, migrasi): tak dibatasi.
select set_config('request.jwt.claims', '', true);
do $$ begin
  update services set cancel_reason = 'Diisi migrasi' where service_no = 'NS-0003';
  assert (select cancel_reason from services where service_no = 'NS-0003') = 'Diisi migrasi';
  raise notice 'ok  tanpa JWT: tidak dibatasi (service_role, migrasi)';
end $$;

do $$ begin raise notice 'UJI 0120 LULUS'; end $$;
rollback;
