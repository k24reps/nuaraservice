-- ============================================================
-- Uji migrasi 0123 (alasan wajib untuk Lunas dengan biaya Rp 0, L-101) di PostgreSQL lokal.
-- Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0123_zero_cost_reason.sql scripts/simulasi/uji-0123.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal 3333.
-- Contoh: tiket FM-0214 Bu Rina, ganti kabel, biaya final Rp 0. Menjadi Lunas tanpa alasan
-- ditolak ("Isi alasan biaya Rp 0."); dengan alasan "perbaikan ulang tanpa biaya" diterima.
-- Tiket FM-0198 Lunas Rp 250.000 dikoreksi ke Rp 0 juga butuh alasan. Baris terakhir yang
-- diharapkan:
--   NOTICE:  UJI 0123 LULUS
-- ============================================================

begin;

\i /tmp/0123_zero_cost_reason.sql

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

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

grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;

-- Entri riwayat seperti yang ditulis aplikasi (alasan hanya pada entri yang memintanya).
create function uji_h(p_status text, p_reason text default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'at', now(), 'status', p_status, 'by', '', 'byName', 'Uji',
    'note', coalesce(p_reason, '-'), 'internal', p_reason is not null, 'reason', p_reason))
$$;

-- Status Lunas hanya bisa lewat settle_service (penjaga "Lunas dan Batal hanya lewat tombol"),
-- jadi pelunasan diuji lewat RPC itu, dengan atau tanpa entri riwayat berisi alasan.
create function uji_settle(p_id uuid, p_reason text default null, p_tumbuh boolean default true, p_bayar numeric default 0)
returns void language plpgsql as $$
declare v_h jsonb;
begin
  select history into v_h from services where id = p_id;
  if p_tumbuh then v_h := v_h || jsonb_build_array(uji_h('lunas', p_reason)); end if;
  perform settle_service(current_setting('uji.org')::uuid, p_id,
    case when p_bayar > 0 then jsonb_build_array(jsonb_build_object('walletId', current_setting('uji.wallet'), 'amount', p_bayar)) else '[]'::jsonb end,
    v_h);
end $$;
grant execute on function uji_settle(uuid, text, boolean, numeric) to authenticated;

-- Tiket uji disiapkan tanpa JWT (service_role): penjaga klien tidak berlaku.
select set_config('request.jwt.claims', '', true);
insert into wallets (id, org_id, name, balance) values ('94100000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas Uji', 1000000);
select '94100000-0000-4000-8000-000000000001'::text as uji_wallet \gset
select set_config('uji.wallet', :'uji_wallet', true);

insert into services (id, org_id, service_no, device, customer_name, status, final_cost, down_payment, history)
select t.id::uuid, current_setting('uji.org')::uuid, t.no, 'Laptop Bu Rina', 'Rina', t.status::service_status, t.final, 0,
       jsonb_build_array(uji_h('diterima'), uji_h('pengerjaan'), uji_h(t.status))
from (values
  ('94000000-0000-4000-8000-000000000001', 'U23-A', 'selesai', 0),
  ('94000000-0000-4000-8000-000000000002', 'U23-B', 'selesai', 0),
  ('94000000-0000-4000-8000-000000000003', 'U23-C', 'selesai', 450000),
  ('94000000-0000-4000-8000-000000000004', 'U23-D', 'selesai', 0),
  ('94000000-0000-4000-8000-000000000005', 'U23-E', 'lunas', 250000),
  ('94000000-0000-4000-8000-000000000006', 'U23-F', 'lunas', 0),
  ('94000000-0000-4000-8000-000000000007', 'U23-G', 'selesai', 0),
  ('94000000-0000-4000-8000-000000000008', 'U23-H', 'selesai', 0),
  ('94000000-0000-4000-8000-000000000009', 'U23-I', 'selesai', 100000),
  ('94000000-0000-4000-8000-000000000010', 'U23-J', 'lunas', 250000)
) as t(id, no, status, final);
-- Tiket klaim garansi menunjuk tiket asli (U23-C).
update services set warranty_claim_of = '94000000-0000-4000-8000-000000000003' where id = '94000000-0000-4000-8000-000000000004';

set local role authenticated;

-- ---------- A. menjadi Lunas dengan biaya Rp 0 ----------
select uji_coba('Admin melunasi Rp 0 tanpa alasan: ditolak', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000001')$q$, false, 'Isi alasan biaya Rp 0.');
select uji_coba('Riwayat tidak bertambah: ditolak', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000001', null, false)$q$, false, 'Isi alasan biaya Rp 0.');
select uji_coba('Alasan hanya spasi: ditolak', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000001', '   ')$q$, false, 'Isi alasan biaya Rp 0.');
select uji_coba('Pemilik juga butuh alasan: ditolak tanpa alasan', '11111111-1111-4111-8111-111111111111', $q$select uji_settle('94000000-0000-4000-8000-000000000002')$q$, false, 'Isi alasan biaya Rp 0.');
select uji_db('Tiket yang ditolak tetap Selesai', $q$select status::text from services where id = '94000000-0000-4000-8000-000000000001'$q$, 'selesai');
select uji_coba('Admin melunasi Rp 0 dengan alasan "perbaikan ulang tanpa biaya": diterima', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000001', 'perbaikan ulang tanpa biaya')$q$, true);
select uji_db('Alasan tercatat di riwayat internal tiket', $q$select count(*)::text from services s, jsonb_array_elements(s.history) e where s.id = '94000000-0000-4000-8000-000000000001' and s.status = 'lunas' and e->>'reason' = 'perbaikan ulang tanpa biaya' and (e->>'internal')::boolean$q$, '1');
select uji_db('Tiket Lunas Rp 0 tanpa pemasukan', $q$select s.status::text || '|' || s.final_cost::bigint || '|' || (select count(*) from incomes i where i.service_id = s.id) from services s where s.id = '94000000-0000-4000-8000-000000000001'$q$, 'lunas|0|0');

-- ---------- B. yang tidak terkena ----------
select uji_coba('Biaya Rp450.000 menjadi Lunas tanpa alasan: diterima', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000003', null, true, 450000)$q$, true);
select uji_coba('Tiket klaim garansi Rp 0 menjadi Lunas tanpa alasan: diterima', '22222222-2222-4222-8222-222222222222', $q$select uji_settle('94000000-0000-4000-8000-000000000004')$q$, true);
select uji_coba('Selesai dengan biaya turun ke Rp 0 (belum Lunas) tanpa alasan: diterima', '22222222-2222-4222-8222-222222222222', $q$update services set final_cost = 0 where id = '94000000-0000-4000-8000-000000000009'$q$, true);

-- ---------- C. Express: tiket Selesai lebih dulu, lalu dilunasi dengan entri Lunas ber-alasan ----------
select uji_coba('Express tanpa alasan: ditolak, tiket tetap Selesai', '11111111-1111-4111-8111-111111111111', $q$select uji_settle('94000000-0000-4000-8000-000000000008')$q$, false, 'Isi alasan biaya Rp 0.');
select uji_db('Tiket Express yang ditolak tetap Selesai', $q$select status::text from services where id = '94000000-0000-4000-8000-000000000008'$q$, 'selesai');
select uji_coba('Express dengan alasan "promo servis": diterima', '11111111-1111-4111-8111-111111111111', $q$select uji_settle('94000000-0000-4000-8000-000000000008', 'promo servis')$q$, true);
select uji_coba('Tiket Rp 0 lain dengan alasan: diterima', '11111111-1111-4111-8111-111111111111', $q$select uji_settle('94000000-0000-4000-8000-000000000007', 'langganan lama')$q$, true);

-- ---------- D. Koreksi Biaya ke Rp 0 ----------
select uji_coba('Lunas Rp250.000 dikoreksi ke Rp 0 tanpa alasan: ditolak', '11111111-1111-4111-8111-111111111111', $q$select correct_service_cost(current_setting('uji.org')::uuid, '94000000-0000-4000-8000-000000000005', 0, current_setting('uji.wallet')::uuid, (select history || jsonb_build_array(uji_h('edit')) from services where id = '94000000-0000-4000-8000-000000000005'))$q$, false, 'Isi alasan biaya Rp 0.');
select uji_db('Biaya final tetap Rp250.000 dan saldo kas tak berubah (Rp1.000.000 + pelunasan Rp450.000 di uji B)', $q$select final_cost::bigint || '|' || (select balance::bigint from wallets where id = '94100000-0000-4000-8000-000000000001') from services where id = '94000000-0000-4000-8000-000000000005'$q$, '250000|1450000');
select uji_coba('Koreksi ke Rp 0 dengan alasan: diterima', '11111111-1111-4111-8111-111111111111', $q$select correct_service_cost(current_setting('uji.org')::uuid, '94000000-0000-4000-8000-000000000005', 0, current_setting('uji.wallet')::uuid, (select history || jsonb_build_array(uji_h('edit', 'salah catat, unit digratiskan')) from services where id = '94000000-0000-4000-8000-000000000005'))$q$, true);
select uji_db('Biaya final Rp 0 dan Rp250.000 dikembalikan dari kas', $q$select final_cost::bigint || '|' || (select balance::bigint from wallets where id = '94100000-0000-4000-8000-000000000001') from services where id = '94000000-0000-4000-8000-000000000005'$q$, '0|1200000');
select uji_coba('Koreksi Rp250.000 ke Rp100.000 tanpa alasan: diterima', '11111111-1111-4111-8111-111111111111', $q$select correct_service_cost(current_setting('uji.org')::uuid, '94000000-0000-4000-8000-000000000010', 100000, current_setting('uji.wallet')::uuid, (select history || jsonb_build_array(uji_h('edit')) from services where id = '94000000-0000-4000-8000-000000000010'))$q$, true);

-- ---------- E. tiket lama dan jalur tanpa JWT ----------
select uji_coba('Tiket lama Lunas Rp 0 tanpa alasan, ubah nama pelanggan: diterima', '11111111-1111-4111-8111-111111111111', $q$update services set customer_name = 'Rina Wijaya' where id = '94000000-0000-4000-8000-000000000006'$q$, true);
select uji_coba('Tiket lama Lunas Rp 0 dikoreksi naik ke Rp300.000 tanpa alasan: diterima', '11111111-1111-4111-8111-111111111111', $q$select correct_service_cost(current_setting('uji.org')::uuid, '94000000-0000-4000-8000-000000000006', 300000, current_setting('uji.wallet')::uuid, (select history || jsonb_build_array(uji_h('edit')) from services where id = '94000000-0000-4000-8000-000000000006'))$q$, true);

reset role;
select set_config('request.jwt.claims', '', true);
update services set final_cost = 0, status = 'selesai' where id = '94000000-0000-4000-8000-000000000006';
do $$ begin update services set status = 'lunas' where id = '94000000-0000-4000-8000-000000000006'; raise notice 'ok  tanpa JWT: Lunas Rp 0 bebas (service_role, migrasi)'; end $$;

-- Pemulihan cadangan memakai INSERT: tiket Lunas Rp 0 lama tetap bisa dipulihkan.
select jsonb_build_object(
  'customers', coalesce((select jsonb_agg(to_jsonb(c)) from customers c), '[]'::jsonb),
  'services', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('customer_phone', '')) from services s where s.id = '94000000-0000-4000-8000-000000000006')
) as uji_payload \gset
set local role authenticated;
select uji_coba('Pemilik memulihkan cadangan berisi tiket Lunas Rp 0 tanpa alasan', '11111111-1111-4111-8111-111111111111',
  format('select restore_org_data(%L::uuid, %L::jsonb)', current_setting('uji.org'), :'uji_payload'), true);
select uji_db('Tiket Lunas Rp 0 pulih', $q$select status::text || '|' || final_cost::bigint from services where service_no = 'U23-F'$q$, 'lunas|0');

reset role;
do $$ begin raise notice 'UJI 0123 LULUS'; end $$;
rollback;
