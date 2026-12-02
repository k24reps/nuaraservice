-- ============================================================
-- Uji migrasi 0110 (diskon servis, L-74) di PostgreSQL lokal. Satu transaksi
-- yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0110_service_discount.sql scripts/simulasi/uji-0110.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal
-- 3333. Contoh utama: Pak Budi, HP Samsung A54, biaya final Rp450.000, DP
-- Rp100.000, diskon Rp25.000: tagihan Rp425.000, sisa Rp325.000. Baris terakhir
-- yang diharapkan:
--   NOTICE:  UJI 0110 LULUS
-- ============================================================

begin;

\i /tmp/0110_service_discount.sql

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


-- Nilai satu kolom numerik tiket, sebagai satu identitas.
create function uji_nilai(p_nama text, p_uid text, p_sql text, p_harapan numeric)
returns void language plpgsql as $$
declare
  v_n numeric;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute p_sql into v_n;
  assert v_n is not distinct from p_harapan, format('%s: harapan %s, hasil %s', p_nama, p_harapan, v_n);
  raise notice 'ok  %', p_nama;
end $$;
grant execute on function uji_nilai(text, text, text, numeric) to authenticated;

-- Tiket uji disiapkan tanpa JWT (service_role): penjaga klien tidak berlaku.
select set_config('request.jwt.claims', '', true);
insert into wallets (id, org_id, name, balance) values ('92000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'Kas Uji', 0);
select '92000000-0000-4000-8000-000000000001'::text as uji_wallet \gset
select set_config('uji.wallet', :'uji_wallet', true);
insert into services (id, org_id, service_no, customer_id, device, customer_name, category, status, final_cost, down_payment, technician_id, technician_name, history)
select t.id::uuid, current_setting('uji.org')::uuid, t.no, 'c0000000-0000-4000-8000-000000000001', 'HP Samsung A54', 'Budi Santoso', 'HP', t.status::service_status, t.final, t.dp, t.tech::uuid, t.techname,
       jsonb_build_array(uji_h('diterima'), uji_h('pengerjaan'), uji_h(t.status))
from (values
  ('91000000-0000-4000-8000-000000000001', 'U10-01', 'selesai', 450000, 100000, null, ''),
  ('91000000-0000-4000-8000-000000000002', 'U10-02', 'selesai', 450000, 100000, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama'),
  ('91000000-0000-4000-8000-000000000003', 'U10-03', 'pengerjaan', 0, 0, null, ''),
  ('91000000-0000-4000-8000-000000000004', 'U10-04', 'selesai', 0, 0, null, ''),
  ('91000000-0000-4000-8000-000000000005', 'U10-05', 'selesai', 450000, 100000, null, '')
) as t(id, no, status, final, dp, tech, techname);

select coalesce(sum(coalesce(final_cost, 0) - coalesce(discount, 0)), 0) as uji_lunas_sebelum from services where status = 'lunas' and org_id = current_setting('uji.org')::uuid \gset
select coalesce(sum(paid_total), 0) as uji_belanja_sebelum from customer_service_stats(current_setting('uji.org')::uuid) where customer_id = 'c0000000-0000-4000-8000-000000000001' \gset

select set_config('uji.lunas0', :'uji_lunas_sebelum', true);
select set_config('uji.belanja0', :'uji_belanja_sebelum', true);

set local role authenticated;

select uji_coba('Admin memberi diskon Rp25.000 pada tiket Selesai Pak Budi', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 25000 where id = '91000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Diskon tersimpan dengan stempel server (nama dan waktu)', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '91000000-0000-4000-8000-000000000001' and discount = 25000 and discount_by_name = 'Sari Dewi' and discount_at is not null and discount_by is not null$q$, 1);
select uji_coba('Stempel palsu dari klien diabaikan saat diskon tak berubah', '22222222-2222-4222-8222-222222222222', $q$update services set discount_by_name = 'Palsu', discount_at = null where id = '91000000-0000-4000-8000-000000000001'$q$, true);
select uji_hitung('Stempel tetap milik server', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '91000000-0000-4000-8000-000000000001' and discount_by_name = 'Sari Dewi' and discount_at is not null$q$, 1);
select uji_coba('Diskon melebihi sisa tagihan (Rp360.000 > Rp350.000): ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 360000 where id = '91000000-0000-4000-8000-000000000001'$q$, false, 'Diskon melebihi sisa tagihan Rp 350.000.');
select uji_coba('Diskon negatif: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set discount = -1 where id = '91000000-0000-4000-8000-000000000001'$q$, false);
select uji_coba('Diskon sebesar sisa tagihan (Rp350.000) diterima', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 350000 where id = '91000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Pemilik mengubah diskon kembali ke Rp25.000', '11111111-1111-4111-8111-111111111111', $q$update services set discount = 25000 where id = '91000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Teknisi Rizal memberi diskon pada tiketnya sendiri: ditolak', '33333333-3333-4333-8333-333333333333', $q$update services set discount = 1000 where id = '91000000-0000-4000-8000-000000000002'$q$, false, 'Hanya Admin atau Pemilik yang bisa memberi diskon.');
select uji_coba('Diskon pada tiket yang bukan Selesai: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 1000 where id = '91000000-0000-4000-8000-000000000003'$q$, false, 'Diskon hanya bisa diisi saat tiket Selesai.');
select uji_coba('Diskon sebelum biaya final ada: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 1000 where id = '91000000-0000-4000-8000-000000000004'$q$, false, 'Isi biaya final dulu sebelum memberi diskon.');
select uji_coba('Menurunkan biaya final sampai diskon tak muat (Rp110.000, sisa Rp10.000): ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set final_cost = 110000 where id = '91000000-0000-4000-8000-000000000001'$q$, false, 'Diskon melebihi sisa tagihan Rp 10.000.');
select uji_coba('Biaya final Rp300.000 (sisa Rp200.000) masih memuat diskon: diterima', '22222222-2222-4222-8222-222222222222', $q$update services set final_cost = 300000 where id = '91000000-0000-4000-8000-000000000001'$q$, true);
select uji_coba('Biaya final kembali Rp450.000', '22222222-2222-4222-8222-222222222222', $q$update services set final_cost = 450000 where id = '91000000-0000-4000-8000-000000000001'$q$, true);

-- Piutang dan hitungan memakai tagihan setelah diskon.
select uji_nilai('Piutang tiket Pak Budi = 450.000 - 25.000 - 100.000 = 325.000', '22222222-2222-4222-8222-222222222222', $q$select outstanding from service_receivables(current_setting('uji.org')::uuid) where service_no = 'U10-01'$q$, 325000);

-- Pelunasan: total pembayaran harus sama dengan sisa setelah diskon.
select uji_coba('Pelunasan Rp350.000 (tanpa memperhitungkan diskon): ditolak', '22222222-2222-4222-8222-222222222222', $q$select settle_service(current_setting('uji.org')::uuid, '91000000-0000-4000-8000-000000000001', jsonb_build_array(jsonb_build_object('walletId', current_setting('uji.wallet'), 'amount', 350000)), (select history || jsonb_build_array(uji_h('lunas')) from services where id = '91000000-0000-4000-8000-000000000001'))$q$, false, 'harus sama dengan sisa tagihan (325000');
select uji_coba('Pelunasan Rp325.000 (sisa setelah diskon): diterima', '22222222-2222-4222-8222-222222222222', $q$select settle_service(current_setting('uji.org')::uuid, '91000000-0000-4000-8000-000000000001', jsonb_build_array(jsonb_build_object('walletId', current_setting('uji.wallet'), 'amount', 325000)), (select history || jsonb_build_array(uji_h('lunas')) from services where id = '91000000-0000-4000-8000-000000000001'))$q$, true);
select uji_hitung('Tiket Lunas dan pemasukan pelunasan Rp325.000 tercatat', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services s where s.id = '91000000-0000-4000-8000-000000000001' and s.status = 'lunas' and s.discount = 25000 and (select coalesce(sum(i.amount), 0) from incomes i where i.service_id = s.id and i.description like 'Pelunasan servis%') = 325000$q$, 1);
select uji_coba('Diskon diubah sesudah Lunas: ditolak', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 0 where id = '91000000-0000-4000-8000-000000000001'$q$, false, 'Diskon hanya bisa diisi saat tiket Selesai.');
select uji_hitung('Ringkasan: nilai tiket Lunas = tagihan setelah diskon', '22222222-2222-4222-8222-222222222222', $q$select count(*) from (select (service_summary(current_setting('uji.org')::uuid, null, now() - interval '1 day', now() + interval '1 day') ->> 'lunas_value')::numeric as v) x where x.v = current_setting('uji.lunas0')::numeric + 425000$q$, 1);
select uji_hitung('Belanja pelanggan naik Rp425.000 (bukan Rp450.000)', '22222222-2222-4222-8222-222222222222', $q$select count(*) from customer_service_stats(current_setting('uji.org')::uuid) where customer_id = 'c0000000-0000-4000-8000-000000000001' and paid_total = current_setting('uji.belanja0')::numeric + 425000$q$, 1);
-- [hanya-saat-migrasi] dasar tanggal diganti 0116 (Diambil) dan laba hanya Pemilik sejak 0118; dibuktikan uji-0116 dan uji-0118
select uji_hitung('Pendapatan per kategori HP = 425.000 (Pak Budi, setelah diskon) + 450.000 (U10-02) + 450.000 (U10-05) = 1.325.000', '22222222-2222-4222-8222-222222222222', $q$select count(*) from category_profit(current_setting('uji.org')::uuid, now() - interval '1 day', now() + interval '1 day') where category = 'HP' and revenue = 1325000$q$, 1);
-- [/hanya-saat-migrasi]

-- Mundur dari Selesai menghapus diskon.
select uji_coba('Diskon Rp25.000 pada tiket U10-05', '22222222-2222-4222-8222-222222222222', $q$update services set discount = 25000 where id = '91000000-0000-4000-8000-000000000005'$q$, true);
select uji_coba('Admin memundurkan U10-05 dari Selesai ke Pengerjaan dengan alasan', '22222222-2222-4222-8222-222222222222', $q$update services set status = 'pengerjaan', history = history || jsonb_build_array(uji_h('pengerjaan', 'Biaya berubah')) where id = '91000000-0000-4000-8000-000000000005'$q$, true);
select uji_hitung('Diskon dan stempelnya terhapus saat mundur dari Selesai', '22222222-2222-4222-8222-222222222222', $q$select count(*) from services where id = '91000000-0000-4000-8000-000000000005' and status = 'pengerjaan' and discount = 0 and discount_by is null and discount_by_name = '' and discount_at is null$q$, 1);

-- Tanpa JWT (service_role, migrasi): tak dibatasi.
reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin update services set discount = 999999 where id = '91000000-0000-4000-8000-000000000003'; raise notice 'ok  tanpa JWT: diskon bebas (service_role, migrasi)'; end $$;

reset role;
do $$ begin raise notice 'UJI 0110 LULUS'; end $$;
rollback;
