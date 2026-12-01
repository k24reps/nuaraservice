-- ============================================================
-- Uji migrasi 0108 (mundur tahap satu langkah, L-72b) di PostgreSQL lokal.
-- Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0108_step_back_stage.sql scripts/simulasi/uji-0108.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal
-- 3333. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0108 LULUS
-- ============================================================

begin;

\i /tmp/0108_step_back_stage.sql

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


-- Entri riwayat seperti yang ditulis aplikasi (alasan hanya pada entri mundur).
create function uji_h(p_status text, p_reason text default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'at', now(), 'status', p_status, 'by', '', 'byName', 'Uji',
    'note', coalesce(p_reason, '-'), 'internal', p_reason is not null, 'reason', p_reason))
$$;

set local role authenticated;

select uji_coba('Admin membuat tiket Biasa untuk Rizal', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express, history, technician_id, technician_name) values ('80000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U8-01', 'HP Uji', 'Pelanggan Uji', 'diterima', false, jsonb_build_array(uji_h('diterima')), 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama')$q$, true);
select uji_coba('Diterima -> Diagnosa', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diagnosa', history = history || jsonb_build_array(uji_h('diagnosa')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Diagnosa -> Konfirmasi biaya (estimasi 450.000)', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi')), estimate_cost = 450000 where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Admin menandai Disetujui', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_decision = 'disetujui' where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Konfirmasi -> Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pengerjaan -> Tunggu part (langkah kerja biasa)', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu', history = history || jsonb_build_array(uji_h('tunggu')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Tunggu part -> Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Teknisi Rizal memundurkan tiketnya sendiri: ditolak', '33333333-3333-4333-8333-333333333333', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Hanya Admin atau Pemilik yang bisa memundurkan tahap.');
select uji_coba('Pengerjaan -> Konfirmasi (dua langkah, melewati Tunggu part): ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Mundur hanya satu langkah, ke Tunggu Sparepart.');
select uji_coba('Pengerjaan -> Diterima: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diterima', history = history || jsonb_build_array(uji_h('diterima', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Mundur hanya satu langkah, ke Tunggu Sparepart.');
select uji_coba('Pengerjaan -> Tunggu part tanpa alasan (langkah kerja biasa, tak perlu alasan)', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'tunggu', history = history || jsonb_build_array(uji_h('tunggu')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Tunggu part -> Diagnosa (melompat): ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diagnosa', history = history || jsonb_build_array(uji_h('diagnosa', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Mundur hanya satu langkah, ke Konfirmasi Biaya.');
select uji_coba('Mundur tanpa alasan: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi', null)) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan memundurkan tahap.');
select uji_coba('Mundur dengan alasan kosong: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi', '   ')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan memundurkan tahap.');
select uji_coba('Mundur tanpa menambah riwayat: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi' where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Isi alasan memundurkan tahap.');
select uji_hitung('Keputusan Disetujui masih ada sebelum mundur sah', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '80000000-0000-4000-8000-000000000001' and estimate_decision = 'disetujui' and status = 'tunggu'$q$, 1);
select uji_coba('Tunggu part -> Konfirmasi biaya dengan alasan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi', 'Harga naik, pelanggan setuju ulang')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Keputusan dan stempel dihapus saat mundur sampai Konfirmasi biaya', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '80000000-0000-4000-8000-000000000001' and status = 'konfirmasi' and estimate_decision is null and estimate_decided_at is null and estimate_decided_by is null and estimate_decided_by_name = ''$q$, 1);
select uji_coba('Estimasi bisa diubah lagi sesudah keputusan dihapus', '22222222-2222-4222-8222-222222222222', $q$update services set estimate_cost = 600000 where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Konfirmasi -> Pengerjaan terkunci lagi', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.');
select uji_coba('Rizal menandai Disetujui (tiketnya) setelah mundur', '33333333-3333-4333-8333-333333333333', $q$update services set estimate_decision = 'disetujui' where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Konfirmasi -> Pengerjaan setelah persetujuan baru', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Riwayat memuat alasan dan penanda internal', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services s, jsonb_array_elements(s.history) e where s.id = '80000000-0000-4000-8000-000000000001' and e->>'reason' = 'Harga naik, pelanggan setuju ulang' and (e->>'internal')::boolean$q$, 1);
select uji_coba('Pengerjaan -> Selesai', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai', history = history || jsonb_build_array(uji_h('selesai')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Teknisi Rizal membuka lagi dari Selesai: ditolak (P21.3)', '33333333-3333-4333-8333-333333333333', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Hanya Admin atau Pemilik yang bisa memundurkan tahap.');
select uji_coba('Pemilik memundurkan Selesai -> Pengerjaan', '11111111-1111-4111-8111-111111111111', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan', 'Salah tandai selesai')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Keputusan tetap Disetujui saat mundur dari Selesai ke Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '80000000-0000-4000-8000-000000000001' and estimate_decision = 'disetujui'$q$, 1);
select uji_coba('Pengerjaan -> Selesai lagi', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'selesai', history = history || jsonb_build_array(uji_h('selesai')) where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Tiket diambil pelanggan', '22222222-2222-4222-8222-222222222222', $q$update services set picked_up = true where id = '80000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Mundur tiket yang sudah diambil: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000001'$q$, false, 'Tiket yang sudah diambil tidak bisa dimundurkan.');
select uji_coba('Admin membuat tiket U8-02', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express, history) values ('80000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'U8-02', 'HP Uji', 'Pelanggan Uji', 'diterima', false, jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('U8-02 Diterima -> Diagnosa', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diagnosa', history = history || jsonb_build_array(uji_h('diagnosa')) where id = '80000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('U8-02 Diagnosa -> Diterima dengan alasan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diterima', history = history || jsonb_build_array(uji_h('diterima', 'Salah pilih tahap')) where id = '80000000-0000-4000-8000-000000000002'$q$, true);
select uji_coba('U8-03: Diterima -> Konfirmasi (Diagnosa dilewati)', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express, history) values ('80000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'U8-03', 'HP Uji', 'Pelanggan Uji', 'diterima', false, jsonb_build_array(uji_h('diterima')))$q$, true);
select uji_coba('U8-03 ke Konfirmasi', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'konfirmasi', history = history || jsonb_build_array(uji_h('konfirmasi')) where id = '80000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('U8-03 mundur dari Konfirmasi: tahap sebelumnya = Diterima (Diagnosa tak pernah dilalui)', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diagnosa', history = history || jsonb_build_array(uji_h('diagnosa', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000003'$q$, false, 'Mundur hanya satu langkah, ke Diterima.');
select uji_coba('U8-03 mundur ke Diterima', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diterima', history = history || jsonb_build_array(uji_h('diterima', 'Salah tandai')) where id = '80000000-0000-4000-8000-000000000003'$q$, true);
select uji_coba('Express langsung Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$insert into services (id, org_id, service_no, device, customer_name, status, is_express, history) values ('80000000-0000-4000-8000-000000000004', current_setting('uji.org')::uuid, 'U8-04', 'HP Uji', 'Pelanggan Uji', 'pengerjaan', true, jsonb_build_array(uji_h('diterima'), uji_h('pengerjaan')))$q$, true);
select uji_coba('Express mundur Pengerjaan -> Diterima', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'diterima', history = history || jsonb_build_array(uji_h('diterima', 'Pelanggan belum jadi menunggu')) where id = '80000000-0000-4000-8000-000000000004'$q$, true);
select uji_hitung('Express tidak kehilangan persetujuan lisan', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '80000000-0000-4000-8000-000000000004' and estimate_decision = 'disetujui' and is_express$q$, 1);
select uji_coba('Express maju lagi Diterima -> Pengerjaan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan')) where id = '80000000-0000-4000-8000-000000000004'$q$, true);
select uji_coba('Tiket Lunas tak bisa dimundurkan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan' where id = '50000000-0000-4000-8000-000000000001'$q$, true);
reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin update services set status = 'lunas' where id = '80000000-0000-4000-8000-000000000002'; raise notice 'ok  disiapkan: U8-02 Lunas oleh postgres'; end $$;
set local role authenticated;
select uji_coba('Lunas -> Pengerjaan oleh Admin: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan','x')) where id = '80000000-0000-4000-8000-000000000002'$q$, false);
reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin update services set status = 'diterima' where id = '80000000-0000-4000-8000-000000000002'; raise notice 'ok  tanpa JWT: tiket bisa dikembalikan bebas (service_role, migrasi)'; end $$;

reset role;
do $$ begin raise notice 'UJI 0108 LULUS'; end $$;
rollback;
