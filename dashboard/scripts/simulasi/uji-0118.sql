-- ============================================================
-- Uji migrasi 0118 (perbaikan hasil audit, L-83) di PostgreSQL lokal. Satu transaksi yang diakhiri
-- ROLLBACK: tidak mengubah apa pun di database yang dipakai.
--
--   bash scripts/simulasi/jalankan.sh 0118_audit_fixes.sql scripts/simulasi/uji-0118.sql
--
-- Identitas: Pemilik (1111), Admin Sari (2222), Teknisi Rizal (3333), Teknisi Dimas (4444). Tiket lama dari
-- satu-toko.sql: NS-0001 milik Rizal (081234567890), NS-0002 milik Sari, NS-0003 belum ditugaskan; ketiganya
-- di Pengerjaan. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0118 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Catatan Log Aktivitas lama dari klien sebelum L-83: meta memuat nomor WA pelanggan.
insert into activity_logs (org_id, action, entity_type, entity_id, entity_label, meta, actor_name)
values (current_setting('uji.org')::uuid, 'customer.update', 'customer', 'c1', 'Budi Santoso', '{"phone":"081234567890"}', 'Uji'),
       (current_setting('uji.org')::uuid, 'uji.lain', 'x', 'x', 'x', '{"label":"tetap"}', 'Uji');

\i /tmp/0118_audit_fixes.sql

create function uji_coba(p_nama text, p_uid text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare
  v_ok boolean := true;
  v_msg text := '';
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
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

create function uji_nilai(p_nama text, p_uid text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- Membaca keadaan database tanpa RLS (definer, tanpa JWT), untuk memeriksa hasil tulisan.
create function uji_db(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql security definer as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '', true);
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- Upsert seperti PostgREST: semua kolom baris yang dibaca klien, ON CONFLICT (id) DO UPDATE SET semuanya.
-- Definer: argumen dievaluasi sebelum uji_coba memasang JWT, jadi barisnya dibaca tanpa RLS.
create function uji_upsert(p_id uuid, p_patch jsonb) returns text language plpgsql security definer as $$
declare r jsonb; cols text; sets text;
begin
  select to_jsonb(s) || p_patch into r from services s where id = p_id;
  select string_agg(quote_ident(a.attname), ','), string_agg(format('%1$I = excluded.%1$I', a.attname), ',')
    into cols, sets
    from pg_attribute a
   where a.attrelid = 'services'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
  return format('insert into services (%s) select %s from jsonb_populate_record(null::services, %L::jsonb) on conflict (id) do update set %s',
                cols, cols, r::text, sets);
end $$;

grant execute on function uji_coba(text, text, text, boolean, text) to authenticated, anon;
grant execute on function uji_nilai(text, text, text, text) to authenticated, anon;
grant execute on function uji_upsert(uuid, jsonb) to authenticated;
grant execute on function uji_db(text, text, text) to authenticated, anon;

-- Data uji (sebagai postgres): NS-0002 sudah Disetujui dan sudah dikabari; akun kas; tiket Selesai milik
-- Rizal yang sudah diambil 2 hari lalu dan satu yang Selesai belum diambil.
alter table services disable trigger user;
update services set estimate_decision = 'disetujui', estimate_decided_by_name = 'Sari Dewi',
       estimate_decided_at = '2026-11-20 10:00+07', link_sent_at = '2026-11-19 09:00+07'
 where service_no = 'NS-0002';
alter table services enable trigger user;
insert into wallets (id, org_id, name, balance) values
  ('b1800000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas Laci', 300000);
insert into services (id, org_id, service_no, device, category, customer_name, status, technician_id, technician_name,
                      final_cost, discount, picked_up, picked_up_at, spareparts)
values
  ('d1800000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'U18-01', 'HP A54', 'HP', 'Pak Budi',
   'lunas', 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', 450000, 25000, true, now() - interval '2 days',
   '[{"kind":"manual","name":"LCD","qty":1,"costPrice":300000,"price":0}]'),
  ('d1800000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'U18-02', 'Laptop', 'Laptop/PC', 'Bu Rina',
   'selesai', 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', 300000, 0, false, null, '[]');

set local role authenticated;

-- ---------- A. upsert baris lama dan tiket baru ----------
select uji_coba('Admin upsert baris penuh NS-0001 (Pengerjaan): lolos', '22222222-2222-4222-8222-222222222222',
  uji_upsert('50000000-0000-4000-8000-000000000001', '{"accessories":"charger"}'), true);
select uji_db('...kelengkapan tersimpan',
  $q$select accessories from services where id = '50000000-0000-4000-8000-000000000001'$q$, 'charger');
select uji_coba('Teknisi Rizal upsert baris penuh tiketnya sendiri: lolos', '33333333-3333-4333-8333-333333333333',
  uji_upsert('50000000-0000-4000-8000-000000000001', '{"accessories":"charger, tas"}'), true);
select uji_coba('Admin upsert NS-0002 yang Disetujui: lolos', '22222222-2222-4222-8222-222222222222',
  uji_upsert('50000000-0000-4000-8000-000000000002', '{"accessories":"tas"}'), true);
select uji_db('...keputusan, stempel, dan link terkirim tidak terhapus',
  $q$select estimate_decision || '|' || estimate_decided_by_name || '|' || (estimate_decided_at = '2026-11-20 10:00+07')::text
       || '|' || (link_sent_at = '2026-11-19 09:00+07')::text from services where service_no = 'NS-0002'$q$,
  'disetujui|Sari Dewi|true|true');
select uji_coba('Tiket Biasa baru langsung Pengerjaan tetap ditolak', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, status)
     values ('d1800000-0000-4000-8000-000000000010', current_setting('uji.org')::uuid, 'U18-10', 'HP', 'Uji', 'pengerjaan')$q$,
  false, 'Tiket baru harus dimulai dari tahap Diterima');
select uji_coba('Tiket Biasa baru mengaku Disetujui', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, status, estimate_decision, link_sent_at)
     values ('d1800000-0000-4000-8000-000000000011', current_setting('uji.org')::uuid, 'U18-11', 'HP', 'Uji', 'diterima', 'disetujui', now())$q$,
  true);
select uji_db('...keputusan dan penanda link dikosongkan',
  $q$select coalesce(estimate_decision, 'null') || '|' || coalesce(link_sent_at::text, 'null') from services where id = 'd1800000-0000-4000-8000-000000000011'$q$,
  'null|null');

-- ---------- B. tiket baru dari klien: tanpa diskon, DP, tanda ambil, tanggal Selesai ----------
select uji_coba('Admin menyisipkan tiket dengan diskon, stempel palsu, DP, dan tanda ambil', '22222222-2222-4222-8222-222222222222',
  $q$insert into services (id, org_id, service_no, device, customer_name, status, final_cost, discount, discount_by_name,
                           discount_at, down_payment, picked_up, picked_up_at, completed_at)
     values ('d1800000-0000-4000-8000-000000000012', current_setting('uji.org')::uuid, 'U18-12', 'HP', 'Uji', 'diterima',
             0, 999999, 'Pemilik (palsu)', '2020-01-01', 500000, true, '2020-01-01', '2020-01-01')$q$, true);
select uji_db('...diskon, stempel, DP, tanda ambil, dan tanggal Selesai dibersihkan server',
  $q$select discount::int || '|' || discount_by_name || '|' || coalesce(discount_at::text, 'null') || '|' || down_payment::int
       || '|' || picked_up || '|' || coalesce(picked_up_at::text, 'null') || '|' || coalesce(completed_at::text, 'null')
       from services where id = 'd1800000-0000-4000-8000-000000000012'$q$,
  '0||null|0|false|null|null');

-- ---------- C. mundur dari Selesai menghapus garansi dan tanggal Selesai di server ----------
reset role;
alter table services disable trigger user;
insert into services (id, org_id, service_no, device, customer_name, status, final_cost, warranty_service_until,
                      warranty_parts_until, completed_at, spareparts, history)
values ('d1800000-0000-4000-8000-000000000020', current_setting('uji.org')::uuid, 'U18-20', 'HP', 'Uji', 'selesai', 450000,
        '2027-01-01', '2027-02-01', '2026-11-28 10:00+07',
        '[{"kind":"manual","name":"LCD","qty":1,"costPrice":300000,"price":0,"warrantyDays":30,"warrantyUntil":"2026-12-28"}]',
        '[{"at":"2026-11-25T10:00:00+07:00","status":"diterima"},{"at":"2026-11-26T10:00:00+07:00","status":"pengerjaan"},{"at":"2026-11-28T10:00:00+07:00","status":"selesai"}]');
alter table services enable trigger user;
set local role authenticated;
select uji_coba('Admin memundurkan U18-20 dari Selesai dengan alasan', '22222222-2222-4222-8222-222222222222',
  $q$update services set status = 'pengerjaan',
       history = history || '[{"at":"2026-12-01T10:00:00+07:00","status":"pengerjaan","reason":"Layar masih berkedip","internal":true}]'
     where id = 'd1800000-0000-4000-8000-000000000020'$q$, true);
select uji_db('...garansi jasa/sparepart, garansi per part, dan tanggal Selesai dihapus server',
  $q$select coalesce(warranty_service_until::text, 'null') || '|' || coalesce(warranty_parts_until::text, 'null') || '|'
       || (spareparts -> 0 ? 'warrantyUntil')::text || '|' || (spareparts -> 0 ? 'warrantyDays')::text || '|'
       || coalesce(completed_at::text, 'null') || '|' || (spareparts -> 0 ->> 'costPrice')
       from services where id = 'd1800000-0000-4000-8000-000000000020'$q$,
  'null|null|false|false|null|300000');
select uji_coba('Catatan riwayat lain saat Pengerjaan', '22222222-2222-4222-8222-222222222222',
  $q$update services set history = history || '[{"at":"2026-12-01T11:00:00+07:00","status":"edit","note":"Pesan dikirim","internal":true}]'
     where id = 'd1800000-0000-4000-8000-000000000020'$q$, true);
select uji_db('...tidak mengisi ulang tanggal Selesai lama',
  $q$select coalesce(completed_at::text, 'null') from services where id = 'd1800000-0000-4000-8000-000000000020'$q$, 'null');
select uji_coba('Diselesaikan ulang 3 Des', '22222222-2222-4222-8222-222222222222',
  $q$update services set status = 'selesai',
       history = history || '[{"at":"2026-12-03T09:00:00+07:00","status":"selesai"}]'
     where id = 'd1800000-0000-4000-8000-000000000020'$q$, true);
select uji_db('...tanggal Selesai = penyelesaian terakhir (3 Des), bukan 28 Nov',
  $q$select (completed_at = '2026-12-03 09:00+07')::text from services where id = 'd1800000-0000-4000-8000-000000000020'$q$, 'true');

-- ---------- D. ringkasan servis: papan teknisi menurut Diambil, rupiah hanya Admin/Pemilik ----------
select uji_nilai('Papan: Rizal 1 unit diambil (U18-01); Selesai belum diambil (U18-02) tak dihitung', '22222222-2222-4222-8222-222222222222',
  $q$select (e ->> 'completed') || '|' || (e ->> 'revenue')
       from jsonb_array_elements((service_summary(current_setting('uji.org')::uuid, null, now() - interval '7 days', now() + interval '1 day')) -> 'leaderboard') e
      where e ->> 'name' = 'Rizal Pratama'$q$, '1|425000.00');
select uji_nilai('Papan bagi Teknisi: jumlah unit tanpa rupiah', '33333333-3333-4333-8333-333333333333',
  $q$select (e ->> 'completed') || '|' || (e ->> 'revenue')
       from jsonb_array_elements((service_summary(current_setting('uji.org')::uuid, null, now() - interval '7 days', now() + interval '1 day')) -> 'leaderboard') e
      where e ->> 'name' = 'Rizal Pratama'$q$, '1|0');
select uji_nilai('Nilai tiket Lunas bagi Teknisi: 0', '33333333-3333-4333-8333-333333333333',
  $q$select (service_summary(current_setting('uji.org')::uuid, null, now() - interval '7 days', now() + interval '1 day')) ->> 'lunas_value'$q$, '0');
select uji_nilai('Nilai tiket Lunas bagi Admin: 425.000', '22222222-2222-4222-8222-222222222222',
  $q$select (service_summary(current_setting('uji.org')::uuid, null, now() - interval '7 days', now() + interval '1 day')) ->> 'lunas_value'$q$, '425000.00');
select uji_nilai('Papan di luar rentang Diambil: kosong', '22222222-2222-4222-8222-222222222222',
  $q$select jsonb_array_length((service_summary(current_setting('uji.org')::uuid, null, now() - interval '30 days', now() - interval '10 days')) -> 'leaderboard')::text$q$, '0');

-- ---------- E. laba dan modal hanya Pemilik ----------
select uji_nilai('Pemilik: laba HP 425.000 - 300.000 = 125.000', '11111111-1111-4111-8111-111111111111',
  $q$select revenue::int || '|' || profit::int from category_profit(current_setting('uji.org')::uuid, now() - interval '7 days', now() + interval '1 day') where category = 'HP'$q$,
  '425000|125000');
select uji_coba('Admin meminta laba per kategori: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select * from category_profit(current_setting('uji.org')::uuid, now() - interval '7 days', now() + interval '1 day')$q$,
  false, 'Laba per kategori hanya untuk Pemilik.');
select uji_coba('Teknisi meminta laba per kategori: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select * from category_profit(current_setting('uji.org')::uuid, now() - interval '7 days', now() + interval '1 day')$q$,
  false, 'Laba per kategori hanya untuk Pemilik.');
select uji_coba('Admin membaca piutang: lolos', '22222222-2222-4222-8222-222222222222',
  $q$select * from service_receivables(current_setting('uji.org')::uuid)$q$, true);
select uji_nilai('...piutang U18-02 Rp300.000', '22222222-2222-4222-8222-222222222222',
  $q$select outstanding::int::text from service_receivables(current_setting('uji.org')::uuid) where service_no = 'U18-02'$q$, '300000');
select uji_coba('Teknisi membaca piutang: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select * from service_receivables(current_setting('uji.org')::uuid)$q$, false, 'Hanya Admin atau Pemilik.');
select uji_coba('Teknisi membaca belanja pelanggan: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select * from customer_service_stats(current_setting('uji.org')::uuid)$q$, false, 'Hanya Admin atau Pemilik.');
select uji_coba('Admin membaca belanja pelanggan: lolos', '22222222-2222-4222-8222-222222222222',
  $q$select * from customer_service_stats(current_setting('uji.org')::uuid)$q$, true);

-- ---------- F. permukaan publik ----------
reset role;
set local role anon;
select uji_coba('Anon membuka alamat nomor urut (track_service): ditolak', null,
  $q$select * from track_service(current_setting('uji.org')::uuid, 'NS-0001')$q$, false, 'permission denied');
select uji_coba('Anon menulis Log Aktivitas lewat fm_log: ditolak', null,
  $q$select fm_log(current_setting('uji.org')::uuid, 'service.delete', 'service', 'x', 'palsu', '{}'::jsonb, null)$q$,
  false, 'permission denied');
select uji_coba('Anon membuka kode lacak: tetap jalan', null,
  $q$select * from track_service_by_code('ABCDEFGHJK')$q$, true);
reset role;
set local role authenticated;
select uji_coba('Staf login membuka alamat nomor urut: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select * from track_service(current_setting('uji.org')::uuid, 'NS-0001')$q$, false, 'permission denied');
select uji_coba('Staf login memanggil fm_log: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select fm_log(current_setting('uji.org')::uuid, 'service.delete', 'service', 'x', 'palsu', '{}'::jsonb, null)$q$,
  false, 'permission denied');

-- ---------- G. absensi: tulis langsung oleh staf memakai jam server ----------
select uji_coba('Rizal menulis absen kemarin langsung: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$insert into attendance (org_id, employee_id, employee_name, date, status, check_in, check_out)
     values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', fm_local_now()::date - 1, 'hadir', '09:00', '17:00')$q$,
  false, 'Absen hanya untuk hari ini.');
select uji_coba('Rizal menulis absen hari ini langsung dengan jam 08:00 pilihannya', '33333333-3333-4333-8333-333333333333',
  $q$insert into attendance (org_id, employee_id, employee_name, date, status, check_in, check_out)
     values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', fm_local_now()::date, 'hadir', '08:00', '23:59')$q$,
  true);
select uji_db('...jam masuk dari server, jam pulang kosong, tak terverifikasi',
  $q$select (check_in = to_char(fm_local_now(), 'HH24:MI'))::text || '|' || coalesce(check_out, 'null') || '|' || location_unverified
       from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = fm_local_now()::date$q$,
  'true|null|true');
select uji_coba('Rizal menutup shift langsung dengan jam 23:59 pilihannya', '33333333-3333-4333-8333-333333333333',
  $q$update attendance set check_out = '23:59' where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = fm_local_now()::date$q$,
  true);
select uji_db('...jam pulang dari server',
  $q$select (check_out = to_char(fm_local_now(), 'HH24:MI'))::text from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = fm_local_now()::date$q$,
  'true');
select uji_coba('Pemilik mencatat absen Dimas kemarin manual 09:00-17:00: lolos', '11111111-1111-4111-8111-111111111111',
  $q$insert into attendance (org_id, employee_id, employee_name, date, status, check_in, check_out)
     values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000004', 'Dimas Teknisi', fm_local_now()::date - 1, 'hadir', '09:00', '17:00')$q$,
  true);
select uji_db('...jam pilihan Pemilik tetap',
  $q$select check_in || '-' || check_out || '|' || total_hours::text from attendance where employee_id = 'a0000000-0000-4000-8000-000000000004' and date = fm_local_now()::date - 1$q$,
  '09:00-17:00|8.00');

-- ---------- H. uang: saldo dan catatan uang hanya lewat transaksi ----------
select uji_coba('Admin menyetel saldo Kas Laci -500.000 langsung: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$update wallets set balance = -500000 where id = 'b1800000-0000-4000-8000-000000000001'$q$,
  false, 'Saldo akun hanya berubah lewat transaksi');
select uji_coba('Admin mengganti nama akun (saldo tetap): lolos', '22222222-2222-4222-8222-222222222222',
  $q$update wallets set name = 'Laci Depan' where id = 'b1800000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pemilik membuat akun baru dengan saldo awal Rp100.000 (wizard): lolos', '11111111-1111-4111-8111-111111111111',
  $q$insert into wallets (id, org_id, name, balance) values ('b1800000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, 'QRIS', 100000)$q$, true);
select uji_coba('Akun baru bersaldo minus: ditolak', '11111111-1111-4111-8111-111111111111',
  $q$insert into wallets (id, org_id, name, balance) values ('b1800000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, 'Minus', -1)$q$,
  false, 'Saldo awal akun tidak boleh minus.');
select uji_coba('Admin menyisipkan pengeluaran Rp500.000 langsung (tanpa RPC): ditolak', '22222222-2222-4222-8222-222222222222',
  $q$insert into expenses (org_id, date, category, amount, wallet_id, description)
     values (current_setting('uji.org')::uuid, current_date, 'Lainnya', 500000, 'b1800000-0000-4000-8000-000000000001', 'langsung')$q$,
  false, 'Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan.');
select uji_coba('Admin mencatat pemasukan lewat RPC: lolos', '22222222-2222-4222-8222-222222222222',
  $q$select record_finance_entry(current_setting('uji.org')::uuid, 'income', current_date, 'Lainnya', 50000, 'b1800000-0000-4000-8000-000000000001', 'uji')$q$, true);
select uji_db('...saldo bergerak lewat RPC (300.000 + 50.000)',
  $q$select balance::int::text from wallets where id = 'b1800000-0000-4000-8000-000000000001'$q$, '350000');
select uji_coba('Admin mengubah nominal pemasukan langsung: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$update incomes set amount = 1 where wallet_id = 'b1800000-0000-4000-8000-000000000001'$q$,
  false, 'Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan.');
select uji_coba('Pemilik menghapus pemasukan langsung: ditolak', '11111111-1111-4111-8111-111111111111',
  $q$delete from incomes where wallet_id = 'b1800000-0000-4000-8000-000000000001'$q$,
  false, 'Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan.');

-- ---------- I. uang integer rupiah ----------
select uji_coba('Pemasukan Rp50.000,50 lewat RPC: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select record_finance_entry(current_setting('uji.org')::uuid, 'income', current_date, 'Lainnya', 50000.5, 'b1800000-0000-4000-8000-000000000001', 'pecahan')$q$,
  false, '_rupiah');
select uji_coba('Estimasi Rp100.000,25: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$update services set estimate_cost = 100000.25 where id = 'd1800000-0000-4000-8000-000000000011'$q$,
  false, 'services_estimate_cost_rupiah');
select uji_coba('Estimasi Rp100.000: lolos', '22222222-2222-4222-8222-222222222222',
  $q$update services set estimate_cost = 100000 where id = 'd1800000-0000-4000-8000-000000000011'$q$, true);

-- ---------- J. cari tiket dari nomor WA ----------
select uji_coba('Admin mengganti nomor NS-0003 ke bentuk 628', '22222222-2222-4222-8222-222222222222',
  $q$update services set customer_phone = '6281377788899' where service_no = 'NS-0003'$q$, true);
select uji_nilai('"0812 3456 7890" menemukan NS-0001 (tersimpan 0812...)', '22222222-2222-4222-8222-222222222222',
  $q$select string_agg(s.service_no, ',' order by s.service_no) from services s where s.id in (select service_ids_by_phone(current_setting('uji.org')::uuid, '0812 3456 7890'))$q$,
  'NS-0001');
select uji_nilai('"+62 812-3456" menemukan NS-0001', '22222222-2222-4222-8222-222222222222',
  $q$select string_agg(s.service_no, ',' order by s.service_no) from services s where s.id in (select service_ids_by_phone(current_setting('uji.org')::uuid, '+62 812-3456'))$q$,
  'NS-0001');
select uji_nilai('"0813 7778" menemukan NS-0003 (tersimpan 628...)', '22222222-2222-4222-8222-222222222222',
  $q$select string_agg(s.service_no, ',' order by s.service_no) from services s where s.id in (select service_ids_by_phone(current_setting('uji.org')::uuid, '0813 7778'))$q$,
  'NS-0003');
select uji_nilai('Digit tersebar "0 8 1 2 9" tak lagi cocok dengan nomor lain', '22222222-2222-4222-8222-222222222222',
  $q$select count(*)::text from service_ids_by_phone(current_setting('uji.org')::uuid, '08129')$q$, '1');
select uji_nilai('Teknisi: hasil kosong', '33333333-3333-4333-8333-333333333333',
  $q$select count(*)::text from service_ids_by_phone(current_setting('uji.org')::uuid, '0812')$q$, '0');
select uji_nilai('Dua digit: tidak dicari', '22222222-2222-4222-8222-222222222222',
  $q$select count(*)::text from service_ids_by_phone(current_setting('uji.org')::uuid, '08')$q$, '0');

-- ---------- L. nomor WA tidak tertinggal di Log Aktivitas lama ----------
-- [hanya-saat-migrasi] pembersihan catatan lama saat 0118 dipasang
select uji_db('Catatan Ubah pelanggan lama tanpa nomor WA (dibersihkan migrasi)',
  $q$select count(*)::text from activity_logs where action in ('customer.create', 'customer.update') and meta ? 'phone'$q$, '0');
-- [/hanya-saat-migrasi]
select uji_db('...catatan lain tetap utuh', $q$select meta ->> 'label' from activity_logs where action = 'uji.lain'$q$, 'tetap');

-- ---------- K. pulihkan cadangan oleh Pemilik ----------
reset role;
insert into service_tracking (service_id, org_id, track_code)
values ('50000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'K7M2Q9XP4B')
on conflict (service_id) do update set track_code = excluded.track_code;
select jsonb_build_object(
  'service_tracking', (select jsonb_agg(to_jsonb(t)) from service_tracking t),
  'customers', (select jsonb_agg(to_jsonb(c)) from customers c),
  'services', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('customer_phone', coalesce(sc.phone, '')))
                 from services s left join service_contacts sc on sc.service_id = s.id)
) as uji_payload \gset
-- Pemulihan ke database baru: kode lacak belum ada di sana.
delete from service_tracking;
set local role authenticated;
select uji_coba('Pemilik memulihkan cadangan', '11111111-1111-4111-8111-111111111111',
  format('select restore_org_data(%L::uuid, %L::jsonb)', current_setting('uji.org'), :'uji_payload'), true);
select uji_db('...keputusan estimasi, stempel, dan link terkirim NS-0002 utuh',
  $q$select estimate_decision || '|' || estimate_decided_by_name || '|' || (estimate_decided_at = '2026-11-20 10:00+07')::text
       || '|' || (link_sent_at = '2026-11-19 09:00+07')::text from services where service_no = 'NS-0002'$q$,
  'disetujui|Sari Dewi|true|true');
select uji_db('...nomor WA tiket kembali ke tabel khusus',
  $q$select phone from service_contacts where service_id = '50000000-0000-4000-8000-000000000001'$q$, '081234567890');
select uji_db('...diskon dan tanda ambil tiket lama utuh',
  $q$select discount::int || '|' || picked_up from services where service_no = 'U18-01'$q$, '25000|true');
select uji_db('...kode lacak NS-0001 sama dengan sebelum pemulihan (QR nota tetap hidup)',
  $q$select track_code from service_tracking where service_id = '50000000-0000-4000-8000-000000000001'$q$, 'K7M2Q9XP4B');

reset role;
do $$ begin raise notice 'UJI 0118 LULUS'; end $$;
rollback;
