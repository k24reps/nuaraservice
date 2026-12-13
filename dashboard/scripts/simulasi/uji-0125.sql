-- ============================================================
-- Uji migrasi 0125 (Laba per Merek, L-105) di PostgreSQL lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0125_brand_profit.sql scripts/simulasi/uji-0125.sql
--
-- Tiket uji memakai tahun 2031 supaya tak bercampur dengan tiket seed. Pemanggil: Pemilik (1111), Admin
-- Sari (2222), Teknisi Rizal (3333). Contoh utama: Samsung dieja tiga cara ("Samsung", "samsung", " Samsung ")
-- menjadi satu baris; jumlah semua baris sama dengan `category_profit`; "Tanpa merek" paling bawah walau
-- labanya terbesar. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0125 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);
\set own '11111111-1111-4111-8111-111111111111'

\i /tmp/0125_brand_profit.sql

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
grant execute on function uji_nilai(text, text, text, text) to authenticated;
grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;

-- Tiket uji. p_picked = tanggal Diambil (null = belum diambil); p_cost = modal satu baris sparepart.
create function uji_tiket(
  p_no text, p_status text, p_cat text, p_brand text, p_final numeric, p_disc numeric, p_cost numeric,
  p_dp numeric, p_picked text, p_hist jsonb default '[]'::jsonb
) returns void language plpgsql as $$
begin
  insert into services (org_id, service_no, device, category, brand, customer_name, status, final_cost, discount,
                        down_payment, spareparts, created_at, completed_at, picked_up, picked_up_at, history, updated_at)
  values (current_setting('uji.org')::uuid, p_no, 'Unit ' || p_no, p_cat, p_brand, 'Uji', p_status::service_status,
          p_final, p_disc, p_dp,
          case when p_cost > 0 then jsonb_build_array(jsonb_build_object('name','Part','qty',1,'costPrice',p_cost,'kind','inventory','deducted',true)) else '[]'::jsonb end,
          '2031-11-10 10:00+07', '2031-11-12 10:00+07', p_picked is not null, p_picked::timestamptz, p_hist,
          coalesce(p_picked::timestamptz, '2031-11-12 10:00+07'));
end $$;

-- Samsung: tiga ejaan, satu merek (HP). Ejaan "Samsung" dipakai dua kali, jadi itu yang tampil.
select uji_tiket('U25-01', 'selesai', 'HP', 'Samsung', 450000, 25000, 100000, 0, '2031-12-03 11:00+07');
select uji_tiket('U25-02', 'selesai', 'HP', 'samsung', 300000, 0, 50000, 0, '2031-12-04 11:00+07');
select uji_tiket('U25-03', 'lunas', 'HP', '  Samsung ', 200000, 0, 0, 0, '2031-12-05 11:00+07');
-- Laptop.
select uji_tiket('U25-04', 'selesai', 'Laptop', 'Asus', 500000, 0, 0, 0, '2031-12-06 11:00+07');
select uji_tiket('U25-05', 'selesai', 'Laptop', 'Lenovo', 700000, 0, 200000, 0, '2031-12-07 11:00+07');
-- Tanpa merek dengan laba TERBESAR: tetap di baris terakhir.
select uji_tiket('U25-06', 'selesai', 'Printer', '', 2000000, 0, 100000, 0, '2031-12-08 11:00+07');
-- Batal 10 Des, DP 100.000 dengan refund 50.000: DP ditahan 50.000, tanpa unit.
select uji_tiket('U25-07', 'batal', 'Printer', 'Canon', 0, 0, 0, 100000, '2031-12-12 10:00+07',
  jsonb_build_array(jsonb_build_object('at','2031-12-10T03:00:00Z','status','batal','note','Tidak jadi','internal',false,'refund',50000)));
insert into expenses (org_id, date, category, amount, description) values (current_setting('uji.org')::uuid, '2031-12-10', 'Refund', 50000, 'Refund DP servis U25-07');
-- Sama banyak: "Acer" dan "ACER"; yang menang urutan kode karakter, "ACER".
select uji_tiket('U25-08', 'selesai', 'Elektronik', 'Acer', 100000, 0, 0, 0, '2031-12-09 11:00+07');
select uji_tiket('U25-09', 'selesai', 'Elektronik', 'ACER', 100000, 0, 0, 0, '2031-12-09 12:00+07');
-- Tidak boleh masuk: terhapus, belum diambil, diambil November.
select uji_tiket('U25-10', 'selesai', 'HP', 'Hantu', 999000, 0, 0, 0, '2031-12-04 10:00+07');
update services set deleted_at = now() where service_no = 'U25-10';
select uji_tiket('U25-11', 'selesai', 'HP', 'Belum', 888000, 0, 0, 0, null);
select uji_tiket('U25-12', 'selesai', 'HP', 'Samsung', 777000, 0, 0, 0, '2031-11-20 11:00+07');
-- Jenis kosong dikelompokkan sebagai "Lainnya" seperti di category_profit.
select uji_tiket('U25-13', 'selesai', '', 'Xiaomi', 120000, 0, 20000, 0, '2031-12-10 11:00+07');
-- Spasi ganda di dalam merek disamakan, dan satu merek bisa lintas jenis perangkat.
select uji_tiket('U25-14', 'selesai', 'Laptop', 'Western  Digital', 60000, 0, 0, 0, '2031-12-11 11:00+07');
select uji_tiket('U25-15', 'selesai', 'Elektronik', 'western digital', 40000, 0, 0, 0, '2031-12-11 12:00+07');

set local role authenticated;

-- ---------- pengelompokan ----------
select uji_nilai('Samsung: tiga ejaan satu baris, 3 unit, omzet 925.000, laba 775.000', :'own',
  $q$select brand || '|' || units || '|' || revenue::int || '|' || profit::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where lower(brand) = 'samsung'$q$,
  'Samsung|3|925000|775000');
select uji_nilai('Hanya satu baris Samsung', :'own',
  $q$select count(*)::text from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where lower(brand) = 'samsung'$q$, '1');
select uji_nilai('Sama banyak (Acer dan ACER): urutan kode karakter menang, tampil "ACER", 2 unit', :'own',
  $q$select brand || '|' || units from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where lower(brand) = 'acer'$q$, 'ACER|2');
select uji_nilai('Spasi ganda disamakan dan lintas jenis perangkat: Western Digital 2 unit omzet 100.000', :'own',
  $q$select brand || '|' || units || '|' || revenue::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where lower(brand) like 'western%'$q$, 'Western Digital|2|100000');
select uji_nilai('Tiket batal: DP ditahan 50.000 masuk merek Canon, tanpa menambah unit', :'own',
  $q$select brand || '|' || units || '|' || revenue::int || '|' || profit::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where brand = 'Canon'$q$, 'Canon|0|50000|50000');
select uji_nilai('Tanpa merek keluar sebagai teks kosong: 1 unit, laba 1.900.000', :'own',
  $q$select units || '|' || profit::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where brand = ''$q$, '1|1900000');
select uji_nilai('Terhapus, belum diambil, dan diambil bulan lain tidak masuk', :'own',
  $q$select count(*)::text from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where brand in ('Hantu', 'Belum')$q$, '0');

-- ---------- urutan ----------
select uji_nilai('Urut laba terbesar, laba sama menurut nama, Tanpa merek terakhir walau labanya terbesar', :'own',
  $q$select string_agg(case when brand = '' then '(kosong)' else brand end, ',') from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$,
  'Samsung,Asus,Lenovo,ACER,Western Digital,Xiaomi,Canon,(kosong)');

-- ---------- jumlah sama dengan category_profit ----------
select uji_nilai('Jumlah unit, omzet, dan laba semua merek = category_profit (semua jenis)', :'own',
  $q$select ((select sum(units) || '|' || sum(revenue)::int || '|' || sum(profit)::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07'))
           = (select sum(units) || '|' || sum(revenue)::int || '|' || sum(profit)::int from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')))::text$q$, 'true');
select uji_nilai('Jumlah yang dikenal: 11 unit, omzet 4.595.000, laba 4.125.000', :'own',
  $q$select sum(units) || '|' || sum(revenue)::int || '|' || sum(profit)::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$, '11|4595000|4125000');

-- ---------- saringan jenis perangkat ----------
select uji_nilai('Laptop: jumlah = baris Laptop di category_profit', :'own',
  $q$select ((select sum(units) || '|' || sum(revenue)::int || '|' || sum(profit)::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Laptop'))
           = (select units || '|' || revenue::int || '|' || profit::int from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where category = 'Laptop'))::text$q$, 'true');
select uji_nilai('Laptop: Asus, Lenovo, Western Digital (Samsung dan merek jenis lain tak ikut)', :'own',
  $q$select string_agg(brand, ',') from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Laptop')$q$, 'Asus,Lenovo,Western Digital');
select uji_nilai('Printer: Canon (tanpa unit) di atas Tanpa merek', :'own',
  $q$select string_agg(case when brand = '' then '(kosong)' else brand end, ',') from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Printer')$q$, 'Canon,(kosong)');
select uji_nilai('Printer: jumlah = baris Printer di category_profit (1 unit, omzet 2.050.000)', :'own',
  $q$select ((select sum(units) || '|' || sum(revenue)::int || '|' || sum(profit)::int from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Printer'))
           = (select units || '|' || revenue::int || '|' || profit::int from category_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07') where category = 'Printer'))::text$q$, 'true');
select uji_nilai('Jenis kosong disaring lewat nama "Lainnya": hanya Xiaomi', :'own',
  $q$select string_agg(brand, ',') from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Lainnya')$q$, 'Xiaomi');
select uji_nilai('Jenis yang tak ada: tanpa baris', :'own',
  $q$select count(*)::text from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'TidakAda')$q$, '0');

-- ---------- periode ----------
select uji_nilai('November: hanya tiket yang diambil di November (Samsung 777.000)', :'own',
  $q$select string_agg(brand || '|' || units || '|' || revenue::int, ',') from brand_profit(current_setting('uji.org')::uuid, '2031-11-01+07', '2031-12-01+07')$q$, 'Samsung|1|777000');
select uji_nilai('Periode kosong: tanpa baris', :'own',
  $q$select count(*)::text from brand_profit(current_setting('uji.org')::uuid, '2040-01-01+07', '2040-02-01+07')$q$, '0');
select uji_nilai('Batas hari: Asus diambil 6 Des 11.00 WIB masuk 6 Des, bukan 5 atau 7', :'own',
  $q$select (select count(*) from brand_profit(current_setting('uji.org')::uuid, '2031-12-06+07', '2031-12-07+07') where brand = 'Asus') || '|' || (select count(*) from brand_profit(current_setting('uji.org')::uuid, '2031-12-05+07', '2031-12-06+07') where brand = 'Asus')$q$, '1|0');

-- ---------- hak akses: hanya Pemilik ----------
select uji_coba('Pemilik membaca laba per merek: lolos', :'own',
  $q$select * from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$, true);
select uji_coba('Admin meminta laba per merek: ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select * from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$,
  false, 'Laba per merek hanya untuk Pemilik.');
select uji_coba('Teknisi meminta laba per merek: ditolak', '33333333-3333-4333-8333-333333333333',
  $q$select * from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07')$q$,
  false, 'Laba per merek hanya untuk Pemilik.');
select uji_coba('Admin dengan saringan jenis perangkat: tetap ditolak', '22222222-2222-4222-8222-222222222222',
  $q$select * from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07', null, 'Laptop')$q$,
  false, 'Laba per merek hanya untuk Pemilik.');

reset role;
set local role anon;
do $$ begin
  begin perform * from brand_profit(current_setting('uji.org')::uuid, '2031-12-01+07', '2032-01-01+07'); assert false, 'anon memanggil brand_profit';
  exception when insufficient_privilege then raise notice 'ok  anon tak bisa memanggil brand_profit'; end;
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin raise notice 'UJI 0125 LULUS'; end $$;
rollback;
