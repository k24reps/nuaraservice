-- ============================================================
-- Uji migrasi 0107 (persetujuan estimasi, Express, urutan tahap, L-72) di
-- PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0107_estimate_approval_and_express.sql scripts/simulasi/uji-0107.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal
-- 3333, Teknisi Dimas 4444. Tiket lama NS-0001..3 berstatus Pengerjaan sebelum
-- migrasi. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0107 LULUS
-- ============================================================

begin;

\i /tmp/0107_estimate_approval_and_express.sql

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

set local role authenticated;

select uji_coba('Admin membuat tiket Biasa (Diterima)', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U7-01', 'HP Uji', 'Pelanggan Uji', 'diterima', false)$q$, true);
select uji_coba('Admin menyodorkan keputusan Disetujui di tiket Biasa baru: diabaikan', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, estimate_decision) values ('70000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'U7-02', 'HP Uji', 'Pelanggan Uji', 'diterima', 'disetujui')$q$, true);
select uji_hitung('Keputusan tiket Biasa baru tetap kosong', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id in ('70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002') and estimate_decision is null$q$, 2);
select uji_coba('Admin membuat tiket Express langsung di Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'U7-03', 'HP Uji', 'Pelanggan Uji', 'pengerjaan', true)$q$, true);
select uji_hitung('Express lahir Disetujui, atas nama Admin, dengan waktu server', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000003' and estimate_decision = 'disetujui' and estimate_decided_by_name = 'Sari Dewi' and estimate_decided_at is not null and estimate_decided_by = 'a0000000-0000-4000-8000-000000000002'$q$, 1);
select uji_coba('Admin membuat tiket Express di Diterima', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000004', current_setting('uji.org')::uuid, 'U7-04', 'HP Uji', 'Pelanggan Uji', 'diterima', true)$q$, true);
select uji_coba('Tiket Biasa langsung di Pengerjaan: ditolak', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000005', current_setting('uji.org')::uuid, 'U7-05', 'HP Uji', 'Pelanggan Uji', 'pengerjaan', false)$q$, false, 'Tiket baru harus dimulai dari tahap Diterima');
select uji_coba('Tiket Biasa langsung di Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000006', current_setting('uji.org')::uuid, 'U7-06', 'HP Uji', 'Pelanggan Uji', 'selesai', false)$q$, false, 'Tiket baru harus dimulai dari tahap Diterima');
select uji_coba('Tiket Express langsung di Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000007', current_setting('uji.org')::uuid, 'U7-07', 'HP Uji', 'Pelanggan Uji', 'selesai', true)$q$, false, 'Tiket baru harus dimulai dari tahap Diterima');
select uji_coba('Teknisi membuat tiket Express: ditolak (L-71b tetap berlaku)', '33333333-3333-4333-8333-333333333333', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000008', current_setting('uji.org')::uuid, 'U7-08', 'HP Uji', 'Pelanggan Uji', 'pengerjaan', true)$q$, false, 'Hanya Admin atau Pemilik yang bisa membuat tiket');
select uji_coba('Klaim garansi lahir Disetujui otomatis', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, warranty_claim_of) values ('70000000-0000-4000-8000-000000000009', current_setting('uji.org')::uuid, 'U7-09', 'HP Uji', 'Pelanggan Uji', 'diterima', '50000000-0000-4000-8000-000000000001')$q$, true);
select uji_hitung('Tiket klaim berstatus Disetujui', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000009' and estimate_decision = 'disetujui'$q$, 1);
-- [hanya-saat-migrasi] pengisian data lama saat 0107 dipasang
select uji_hitung('Tiket lama (Pengerjaan) dianggap Disetujui oleh "Data lama"', '11111111-1111-4111-8111-111111111111', $q$select count(*) from services where service_no in ('NS-0001','NS-0002','NS-0003') and estimate_decision = 'disetujui' and estimate_decided_by_name = 'Data lama' and not is_express$q$, 3);
-- [/hanya-saat-migrasi]
select uji_coba('Biasa Diterima -> Pengerjaan: ditolak, wajib Konfirmasi biaya', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Tiket biasa harus melewati Konfirmasi biaya dan disetujui dulu.');
select uji_coba('Biasa Diterima -> Tunggu part: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Tiket biasa harus melewati Konfirmasi biaya');
select uji_coba('Biasa Diterima -> Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Selesai hanya bisa dari tahap Pengerjaan.');
select uji_coba('Biasa Diterima -> Diagnosa', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diagnosa' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Biasa Diagnosa -> Pengerjaan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Tiket biasa harus melewati Konfirmasi biaya');
select uji_coba('Biasa Diagnosa -> Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Selesai hanya bisa dari tahap Pengerjaan.');
select uji_coba('Biasa Diagnosa -> Konfirmasi biaya', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', estimate_cost = 450000 where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Biasa Konfirmasi -> Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Selesai hanya bisa dari tahap Pengerjaan.');
select uji_coba('Biasa Konfirmasi -> Pengerjaan tanpa keputusan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.');
select uji_coba('Biasa Konfirmasi -> Tunggu part tanpa keputusan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.');
select uji_coba('Admin menandai Ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = 'ditolak' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Ditolak tercatat atas nama Admin', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000001' and estimate_decision = 'ditolak' and estimate_decided_by_name = 'Sari Dewi'$q$, 1);
select uji_coba('Konfirmasi -> Pengerjaan saat Ditolak: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Estimasi belum disetujui pelanggan.');
select uji_coba('Estimasi masih bisa diubah selama Ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_cost = 400000 where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Admin menandai Disetujui dengan stempel palsu', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = 'disetujui', estimate_decided_by_name = 'Palsu', estimate_decided_at = '2000-01-01' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Stempel Disetujui dari server, bukan dari klien', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000001' and estimate_decision = 'disetujui' and estimate_decided_by_name = 'Sari Dewi' and estimate_decided_at > now() - interval '1 minute'$q$, 1);
select uji_coba('Estimasi yang sudah Disetujui diubah: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_cost = 500000 where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Estimasi sudah disetujui. Selisih biaya diisi di biaya final saat Selesai.');
select uji_coba('Estimasi yang sama dikirim ulang (baris penuh): lolos', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_cost = 400000, device = 'HP Uji 2' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Keputusan dihapus: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = null where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Keputusan estimasi tidak bisa dihapus.');
select uji_coba('Keputusan Disetujui -> Ditolak selama masih di Konfirmasi: boleh', '11111111-1111-4111-8111-111111111111', $q$update services set estimate_decision = 'ditolak' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pemilik menyetujui ulang', '11111111-1111-4111-8111-111111111111', $q$update services set estimate_decision = 'disetujui' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Stempel kini atas nama Pemilik', '11111111-1111-4111-8111-111111111111', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000001' and estimate_decided_by_name = 'Pemilik Uji'$q$, 1);
select uji_coba('Konfirmasi -> Tunggu part setelah Disetujui', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Tunggu part -> Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Selesai hanya bisa dari tahap Pengerjaan.');
select uji_coba('Tunggu part -> Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Keputusan diubah di luar Konfirmasi biaya: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = 'ditolak' where id = '70000000-0000-4000-8000-000000000001'$q$, false, 'Keputusan estimasi hanya bisa diubah selama tiket di Konfirmasi biaya.');
select uji_coba('Pengerjaan -> Tunggu part', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Tunggu part -> Pengerjaan lagi', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pengerjaan -> Selesai', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
-- [hanya-saat-migrasi] "buka lagi" Selesai -> Pengerjaan diganti mundur tahap beralasan oleh 0108 (P21.3); dibuktikan uji-0108
select uji_coba('Selesai dibuka lagi -> Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
-- [/hanya-saat-migrasi]
select uji_coba('Stempel tidak berubah oleh pembaruan lain', '22222222-2222-4222-8222-222222222222', $q$update services set complaint = 'Diperiksa' where id = '70000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Stempel Pemilik masih utuh', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000001' and estimate_decided_by_name = 'Pemilik Uji'$q$, 1);
select uji_coba('Biasa Diterima -> Konfirmasi biaya (Diagnosa dilewati)', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi' where id = '70000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('Keputusan dihapus lewat tiket lain: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = null where id = '70000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('Express Pengerjaan -> Selesai', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('Express Diterima -> Pengerjaan tanpa persetujuan lagi', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000004'$q$, true);
select uji_coba('Express: jenis tiket diubah ke Biasa: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set is_express = false where id = '70000000-0000-4000-8000-000000000004'$q$, false, 'Jenis tiket tidak bisa diubah');
select uji_coba('Biasa: jenis tiket diubah ke Express: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set is_express = true where id = '70000000-0000-4000-8000-000000000002'$q$, false, 'Jenis tiket tidak bisa diubah');
select uji_coba('Express: estimasi yang disetujui lisan tak bisa diubah', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_cost = 1 where id = '70000000-0000-4000-8000-000000000004'$q$, false, 'Estimasi sudah disetujui.');
select uji_coba('Admin membuat tiket Biasa untuk Rizal', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express, technician_id, technician_name) values ('70000000-0000-4000-8000-000000000010', current_setting('uji.org')::uuid, 'U7-10', 'HP Uji', 'Pelanggan Uji', 'diterima', false, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama')$q$, true);
select uji_coba('Rizal memajukan tiketnya ke Konfirmasi biaya', '33333333-3333-4333-8333-333333333333', $q$update services set status = 'konfirmasi' where id = '70000000-0000-4000-8000-000000000010'$q$, true);
select uji_coba('Rizal menandai Disetujui di tiketnya', '33333333-3333-4333-8333-333333333333', $q$update services set estimate_decision = 'disetujui' where id = '70000000-0000-4000-8000-000000000010'$q$, true);
select uji_hitung('Stempel atas nama Rizal', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '70000000-0000-4000-8000-000000000010' and estimate_decided_by_name = 'Rizal Pratama'$q$, 1);
select uji_coba('Rizal ke Pengerjaan setelah Disetujui', '33333333-3333-4333-8333-333333333333', $q$update services set status = 'pengerjaan' where id = '70000000-0000-4000-8000-000000000010'$q$, true);
select uji_coba('Dimas menandai keputusan di tiket Rizal: ditolak (L-71b)', '44444444-4444-4444-8444-444444444444', $q$update services set estimate_decision = 'ditolak' where id = '70000000-0000-4000-8000-000000000010'$q$, false, 'Tiket ini ditugaskan ke Rizal Pratama.');
select uji_coba('Admin membuat tiket belum ditugaskan', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express) values ('70000000-0000-4000-8000-000000000011', current_setting('uji.org')::uuid, 'U7-11', 'HP Uji', 'Pelanggan Uji', 'diterima', false)$q$, true);
select uji_coba('Rizal menandai keputusan di tiket belum ditugaskan: ditolak', '33333333-3333-4333-8333-333333333333', $q$update services set estimate_decision = 'disetujui' where id = '70000000-0000-4000-8000-000000000011'$q$, false, 'Tiket ini belum ditugaskan ke teknisi.');
reset role;
-- Tanpa JWT: klaim identitas terakhir dikosongkan, seperti service_role atau migrasi.
select set_config('request.jwt.claims', '', true);
do $$ begin update services set status = 'selesai' where id = '70000000-0000-4000-8000-000000000011'; raise notice 'ok  tanpa JWT: tidak dibatasi (service_role, migrasi)'; end $$;
set local role authenticated;

reset role;
do $$ begin raise notice 'UJI 0107 LULUS'; end $$;
rollback;
