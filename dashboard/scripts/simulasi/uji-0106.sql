-- ============================================================
-- Uji migrasi 0106 (peran Teknisi di database, L-71b). Satu transaksi yang
-- diakhiri ROLLBACK: tidak mengubah apa pun di database yang dipakai.
--
-- Dijalankan lewat simulasi lokal (scripts/simulasi/jalankan.sh, yang memasang
-- toko uji dari satu-toko.sql sebelum berkas ini), atau di server sungguhan
-- dengan toko dan staf sungguhan bila UUID di bawah disesuaikan:
--
--   bash scripts/simulasi/jalankan.sh 0106_teknisi_role_hardening.sql scripts/simulasi/uji-0106.sql
--
-- Identitas: Pemilik (1111), Admin Sari (2222), Teknisi Rizal (3333), Teknisi
-- Dimas (4444). Tiket lama: NS-0001 milik Rizal, NS-0002 milik Sari, NS-0003
-- belum ditugaskan; semuanya berisi nomor WA di kolom lama sebelum migrasi.
-- Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0106 LULUS
-- ============================================================

begin;

\i /tmp/0106_teknisi_role_hardening.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Menjalankan satu pernyataan sebagai satu identitas; mencocokkan lolos/ditolak
-- dan, bila ditolak, potongan pesannya.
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

-- Menghitung baris yang terlihat identitas itu.
create function uji_hitung(p_nama text, p_uid text, p_sql text, p_harapan bigint)
returns void language plpgsql as $$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute p_sql into v_n;
  assert v_n = p_harapan, format('%s: harapan %s, hasil %s', p_nama, p_harapan, v_n);
  raise notice 'ok  %', p_nama;
end $$;

grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;
grant execute on function uji_hitung(text, text, text, bigint) to authenticated;

-- ---------- A. data lama selamat dari migrasi (sebagai postgres, tanpa JWT) ----------
do $$
begin
  assert (select count(*) from service_contacts) = 3, 'nomor lama tidak tersalin ke service_contacts';
  assert (select count(*) from services where customer_phone <> '') = 0, 'kolom lama masih berisi nomor';
  assert (select phone from service_contacts where service_id = '50000000-0000-4000-8000-000000000001') = '081234567890',
    'nomor NS-0001 berubah';
  raise notice 'ok  backfill: 3 nomor pindah, kolom lama kosong';
end $$;

set local role authenticated;

-- ---------- A. siapa yang bisa membaca nomor ----------
select uji_hitung('Pemilik membaca 3 nomor', '11111111-1111-4111-8111-111111111111', 'select count(*) from service_contacts', 3);
select uji_hitung('Admin membaca 3 nomor', '22222222-2222-4222-8222-222222222222', 'select count(*) from service_contacts', 3);
select uji_hitung('Teknisi Rizal membaca 0 nomor', '33333333-3333-4333-8333-333333333333', 'select count(*) from service_contacts', 0);
select uji_hitung('Teknisi Dimas membaca 0 nomor', '44444444-4444-4444-8444-444444444444', 'select count(*) from service_contacts', 0);
select uji_hitung('Teknisi: kolom customer_phone di tiket kosong semua', '33333333-3333-4333-8333-333333333333',
  $q$select count(*) from services where customer_phone <> ''$q$, 0);
select uji_hitung('Teknisi tetap melihat 3 tiket (nama pelanggan terbaca)', '33333333-3333-4333-8333-333333333333',
  $q$select count(*) from services where customer_name = 'Budi Santoso'$q$, 3);

-- Klien tidak bisa menulis tabel nomor langsung, siapa pun perannya.
select uji_coba('Admin menulis service_contacts langsung: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$update service_contacts set phone = '0000'$q$, false);
select uji_coba('Pemilik menghapus service_contacts langsung: ditolak', '11111111-1111-4111-8111-111111111111',
  $q$delete from service_contacts$q$, false);
select uji_coba('Pemilik menyisipkan service_contacts langsung: ditolak', '11111111-1111-4111-8111-111111111111',
  $q$insert into service_contacts (service_id, org_id, phone) values ('50000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, '1')$q$, false);

-- ---------- A. menulis nomor ----------
select uji_coba('Admin mengisi nomor NS-0003', '22222222-2222-4222-8222-222222222222',
  $q$update services set customer_phone = '0813-9999' where id = '50000000-0000-4000-8000-000000000003'$q$, true);
select uji_hitung('Nomor NS-0003 masuk ke tabel khusus', '22222222-2222-4222-8222-222222222222',
  $q$select count(*) from service_contacts where service_id = '50000000-0000-4000-8000-000000000003' and phone = '0813-9999'$q$, 1);
select uji_hitung('Kolom customer_phone NS-0003 tetap kosong', '22222222-2222-4222-8222-222222222222',
  $q$select count(*) from services where id = '50000000-0000-4000-8000-000000000003' and customer_phone = ''$q$, 1);

select uji_coba('Teknisi mengisi nomor di tiketnya sendiri: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$update services set customer_phone = '0800' where id = '50000000-0000-4000-8000-000000000001'$q$, false,
  'Hanya Admin atau Pemilik yang bisa mengisi nomor WA');
select uji_coba('Teknisi menyimpan baris penuh dengan nomor kosong: lolos, nomor tidak terhapus', '33333333-3333-4333-8333-333333333333',
  $q$update services set customer_phone = '', complaint = 'Layar retak' where id = '50000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Nomor NS-0001 tidak terhapus oleh Teknisi', '11111111-1111-4111-8111-111111111111',
  $q$select count(*) from service_contacts where service_id = '50000000-0000-4000-8000-000000000001' and phone = '081234567890'$q$, 1);

-- Upsert seperti klien (insert ... on conflict do update) oleh Admin dengan nomor baru.
select uji_coba('Admin upsert tiket lama dengan nomor baru', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, customer_phone, status)
     values ('50000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'NS-0003', 'Printer Epson L3110', 'Budi Santoso', '0813-7777', 'pengerjaan')
     on conflict (id) do update set customer_phone = excluded.customer_phone$q$, true);
select uji_hitung('Upsert memperbarui nomor di tabel khusus', '22222222-2222-4222-8222-222222222222',
  $q$select count(*) from service_contacts where service_id = '50000000-0000-4000-8000-000000000003' and phone = '0813-7777'$q$, 1);

-- ---------- B. Teknisi tidak membuat tiket ----------
select uji_coba('Teknisi Rizal membuat tiket: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$insert into services (org_id, service_no, device, customer_name, status)
     values (current_setting('uji.org')::uuid, 'NS-9001', 'HP Uji', 'Pelanggan Uji', 'diterima')$q$, false,
  'Hanya Admin atau Pemilik yang bisa membuat tiket');
select uji_coba('Teknisi Dimas membuat tiket: ditolak', '44444444-4444-4444-8444-444444444444',
  $q$insert into services (org_id, service_no, device, customer_name, status)
     values (current_setting('uji.org')::uuid, 'NS-9002', 'HP Uji', 'Pelanggan Uji', 'diterima')$q$, false,
  'Hanya Admin atau Pemilik yang bisa membuat tiket');
select uji_coba('Admin membuat tiket dengan nomor', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, customer_phone, status)
     values ('50000000-0000-4000-8000-000000000009', current_setting('uji.org')::uuid, 'NS-9003', 'HP Uji', 'Pelanggan Uji', '0811-1111', 'diterima')$q$, true);
select uji_hitung('Nomor tiket baru Admin tersimpan di tabel khusus', '11111111-1111-4111-8111-111111111111',
  $q$select count(*) from service_contacts where service_id = '50000000-0000-4000-8000-000000000009' and phone = '0811-1111'$q$, 1);
select uji_coba('Pemilik membuat tiket', '11111111-1111-4111-8111-111111111111',
  $q$insert into services (org_id, service_no, device, customer_name, status)
     values (current_setting('uji.org')::uuid, 'NS-9004', 'HP Uji', 'Pelanggan Uji', 'diterima')$q$, true);

-- Klaim garansi: tiket klaim memakai nomor tiket asal lewat tabel khusus.
select uji_coba('Admin membuat tiket klaim (nomor kosong): nomor dari tiket asal', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, status, warranty_claim_of)
     values ('50000000-0000-4000-8000-000000000008', current_setting('uji.org')::uuid, 'NS-9005', 'HP Samsung A54', 'Budi Santoso', 'diterima', '50000000-0000-4000-8000-000000000001')$q$, true);
select uji_hitung('Tiket klaim mewarisi nomor tiket asal', '22222222-2222-4222-8222-222222222222',
  $q$select count(*) from service_contacts where service_id = '50000000-0000-4000-8000-000000000008' and phone = '081234567890'$q$, 1);
select uji_coba('Teknisi memanggil RPC klaim garansi: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select create_warranty_claim(current_setting('uji.org')::uuid, '50000000-0000-4000-8000-000000000001', 'NS-9006', 'Rusak lagi', 'x', 'x', 0, null, '[{"kind":"service"}]'::jsonb)$q$, false);

-- ---------- B. Teknisi hanya mengubah tiketnya ----------
select uji_coba('Rizal mengubah tiketnya sendiri (NS-0001)', '33333333-3333-4333-8333-333333333333',
  $q$update services set complaint = 'Layar retak parah', estimate_cost = 450000 where id = '50000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Rizal mengubah tiket Sari (NS-0002): ditolak dengan nama teknisi', '33333333-3333-4333-8333-333333333333',
  $q$update services set complaint = 'x' where id = '50000000-0000-4000-8000-000000000002'$q$, false,
  'Tiket ini ditugaskan ke Sari Dewi.');
select uji_coba('Rizal mengubah tiket belum ditugaskan (NS-0003): ditolak', '33333333-3333-4333-8333-333333333333',
  $q$update services set complaint = 'x' where id = '50000000-0000-4000-8000-000000000003'$q$, false,
  'Tiket ini belum ditugaskan ke teknisi.');
select uji_coba('Dimas mengubah tiket Rizal (NS-0001): ditolak dengan nama teknisi', '44444444-4444-4444-8444-444444444444',
  $q$update services set complaint = 'x' where id = '50000000-0000-4000-8000-000000000001'$q$, false,
  'Tiket ini ditugaskan ke Rizal Pratama.');
select uji_coba('Rizal menugaskan tiketnya ke Dimas: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$update services set technician_id = 'a0000000-0000-4000-8000-000000000004', technician_name = 'Dimas Teknisi' where id = '50000000-0000-4000-8000-000000000001'$q$, false,
  'menugaskan teknisi');
select uji_coba('Rizal mengubah nama pelanggan tiketnya: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$update services set customer_name = 'Orang Lain' where id = '50000000-0000-4000-8000-000000000001'$q$, false,
  'mengubah data pelanggan');
select uji_coba('Rizal upsert baris penuh ke tiketnya sendiri (jalur klien)', '33333333-3333-4333-8333-333333333333',
  $q$insert into services (id, org_id, service_no, device, customer_name, customer_phone, status, technician_id, technician_name)
     values ('50000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'NS-0001', 'HP Samsung A54', 'Budi Santoso', '', 'pengerjaan', 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama')
     on conflict (id) do update set device = excluded.device, customer_phone = excluded.customer_phone$q$, true);
select uji_coba('Rizal upsert ke tiket Sari: ditolak lewat jalur UPDATE', '33333333-3333-4333-8333-333333333333',
  $q$insert into services (id, org_id, service_no, device, customer_name, status, technician_id, technician_name)
     values ('50000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'NS-0002', 'Laptop curian', 'Budi Santoso', 'pengerjaan', 'a0000000-0000-4000-8000-000000000002', 'Sari Dewi')
     on conflict (id) do update set device = excluded.device$q$, false,
  'Tiket ini ditugaskan ke Sari Dewi.');

-- RPC definer tetap membawa JWT Teknisi, jadi ikut dijaga.
select uji_coba('Rizal memakai RPC sparepart di tiketnya sendiri', '33333333-3333-4333-8333-333333333333',
  $q$select update_service_parts(current_setting('uji.org')::uuid, '50000000-0000-4000-8000-000000000001', '[]'::jsonb)$q$, true);
select uji_coba('Rizal memakai RPC sparepart di tiket Sari: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select update_service_parts(current_setting('uji.org')::uuid, '50000000-0000-4000-8000-000000000002', '[]'::jsonb)$q$, false,
  'Tiket ini ditugaskan ke Sari Dewi.');

-- Admin dan Pemilik tidak dibatasi; penugasan oleh Admin membuka tiket bagi Teknisi.
select uji_coba('Admin mengubah tiket Rizal', '22222222-2222-4222-8222-222222222222',
  $q$update services set complaint = 'Diperiksa Admin' where id = '50000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pemilik mengubah tiket Sari', '11111111-1111-4111-8111-111111111111',
  $q$update services set complaint = 'Diperiksa Pemilik' where id = '50000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('Admin menugaskan NS-0003 ke Dimas', '22222222-2222-4222-8222-222222222222',
  $q$update services set technician_id = 'a0000000-0000-4000-8000-000000000004', technician_name = 'Dimas Teknisi' where id = '50000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('Dimas kini mengubah NS-0003', '44444444-4444-4444-8444-444444444444',
  $q$update services set complaint = 'Dikerjakan Dimas' where id = '50000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('Rizal kini ditolak di NS-0003 (milik Dimas)', '33333333-3333-4333-8333-333333333333',
  $q$update services set complaint = 'x' where id = '50000000-0000-4000-8000-000000000003'$q$, false,
  'Tiket ini ditugaskan ke Dimas Teknisi.');

-- ---------- C. customers: Admin dan Pemilik saja ----------
select uji_hitung('Rizal membaca 0 pelanggan', '33333333-3333-4333-8333-333333333333', 'select count(*) from customers', 0);
select uji_hitung('Dimas membaca 0 pelanggan', '44444444-4444-4444-8444-444444444444', 'select count(*) from customers', 0);
select uji_hitung('Admin membaca 1 pelanggan', '22222222-2222-4222-8222-222222222222', 'select count(*) from customers', 1);
select uji_hitung('Pemilik membaca 1 pelanggan', '11111111-1111-4111-8111-111111111111', 'select count(*) from customers', 1);
select uji_coba('Rizal membuat pelanggan: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$insert into customers (org_id, name, phone) values (current_setting('uji.org')::uuid, 'Baru', '0899')$q$, false);
select uji_coba('Admin membuat pelanggan', '22222222-2222-4222-8222-222222222222',
  $q$insert into customers (org_id, name, phone) values (current_setting('uji.org')::uuid, 'Baru', '0899')$q$, true);

-- ---------- sync_customer_to_services ----------
select uji_coba('Rizal memanggil sync pelanggan: Forbidden', '33333333-3333-4333-8333-333333333333',
  $q$select sync_customer_to_services(current_setting('uji.org')::uuid, 'c0000000-0000-4000-8000-000000000001')$q$, false, 'Forbidden');
select uji_coba('Admin mengubah nomor pelanggan', '22222222-2222-4222-8222-222222222222',
  $q$update customers set phone = '081200000000' where id = 'c0000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Admin menyinkronkan pelanggan ke tiketnya', '22222222-2222-4222-8222-222222222222',
  $q$select sync_customer_to_services(current_setting('uji.org')::uuid, 'c0000000-0000-4000-8000-000000000001')$q$, true);
select uji_hitung('Semua tiket pelanggan itu kini bernomor baru', '22222222-2222-4222-8222-222222222222',
  $q$select count(*) from service_contacts c join services s on s.id = c.service_id
     where s.customer_id = 'c0000000-0000-4000-8000-000000000001' and c.phone = '081200000000'$q$, 3);
select uji_hitung('Sinkron kedua tidak menyentuh tiket (idempoten)', '22222222-2222-4222-8222-222222222222',
  $q$select sync_customer_to_services(current_setting('uji.org')::uuid, 'c0000000-0000-4000-8000-000000000001')$q$, 0);

-- ---------- D. setelan toko: Pemilik saja ----------
select uji_coba('Admin menulis setelan toko: tidak mengubah baris', '22222222-2222-4222-8222-222222222222',
  $q$update organizations set name = 'Diganti Admin'$q$, true);
select uji_hitung('Nama toko tetap setelah Admin mencoba', '11111111-1111-4111-8111-111111111111',
  $q$select count(*) from organizations where name = 'Nuara Service'$q$, 1);
select uji_coba('Pemilik menulis setelan toko', '11111111-1111-4111-8111-111111111111',
  $q$update organizations set name = 'Nuara Service Uji'$q$, true);
select uji_hitung('Nama toko berubah oleh Pemilik', '11111111-1111-4111-8111-111111111111',
  $q$select count(*) from organizations where name = 'Nuara Service Uji'$q$, 1);

reset role;
do $$ begin raise notice 'UJI 0106 LULUS'; end $$;
rollback;
