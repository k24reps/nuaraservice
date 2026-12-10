-- ============================================================
-- Uji migrasi 0121 (satukan kategori tiket, L-90) di PostgreSQL lokal. Satu transaksi
-- yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0121_satukan_kategori_tiket.sql scripts/simulasi/uji-0121.sql
--
-- Contoh: toko punya tiket "Laptop" (Bu Rina), "PC / Komputer", "Laptop/PC", "HP / Smartphone",
-- "HP/Tablet", "Printer", "Elektronik" dan satu "Lainnya". Laporan Laba per Kategori memecahnya
-- jadi tujuh baris; sesudah migrasi tinggal empat jenis baku + "Lainnya". Hanya kolom kategori
-- yang boleh berubah. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0121 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Keadaan SEBELUM migrasi: tiket dengan ejaan campur (dibuat tanpa JWT, seperti impor).
insert into services (id, org_id, service_no, device, customer_name, status, category, final_cost)
select t.id::uuid, o.id, t.no, t.device, 'Bu Rina', 'diterima', t.kategori, t.biaya
from organizations o,
  (values
    ('d3000000-0000-4000-8000-000000000001', 'U21-01', 'Asus A416',   'Laptop',          1500000),
    ('d3000000-0000-4000-8000-000000000002', 'U21-02', 'PC Rakitan',  'PC / Komputer',    250000),
    ('d3000000-0000-4000-8000-000000000003', 'U21-03', 'Lenovo E41',  'Laptop/PC',        300000),
    ('d3000000-0000-4000-8000-000000000004', 'U21-04', 'Samsung A54', 'HP / Smartphone',  400000),
    ('d3000000-0000-4000-8000-000000000005', 'U21-05', 'iPad 9',      'HP/Tablet',        500000),
    ('d3000000-0000-4000-8000-000000000006', 'U21-06', 'Epson L3110', 'Printer',          150000),
    ('d3000000-0000-4000-8000-000000000007', 'U21-07', 'Kipas Angin', 'Elektronik',        75000),
    ('d3000000-0000-4000-8000-000000000008', 'U21-08', 'Speaker',     'Lainnya',           50000),
    ('d3000000-0000-4000-8000-000000000009', 'U21-09', 'Acer Aspire', '  laptop ',        100000),
    ('d3000000-0000-4000-8000-00000000000a', 'U21-10', 'Tanpa jenis', '',                  10000)
  ) as t(id, no, device, kategori, biaya);

-- Satu tiket Batal lama dan satu catatan keuangan untuk memastikan kolom lain tak ikut berubah.
update services set status = 'batal', history = jsonb_build_array(
  jsonb_build_object('at', now(), 'status', 'batal', 'by', '', 'byName', 'Uji', 'note', 'Pelanggan tidak jadi', 'internal', false, 'refund', 0))
where service_no = 'U21-01';

create temp table sebelum as
  select id, to_jsonb(s) - 'category' as isi, category from services s;
select count(*) as jumlah_sebelum from services \gset
select sum(final_cost) as uang_sebelum from services \gset

\i /tmp/0121_satukan_kategori_tiket.sql

create function uji_teks(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan "%s", hasil "%s"', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

-- ---------- A. pemetaan ----------
-- [hanya-saat-migrasi] pengisian data lama saat 0121 dipasang
select uji_teks('Laptop -> Laptop/PC',
  $q$select category from services where service_no = 'U21-01'$q$, 'Laptop/PC');
select uji_teks('PC / Komputer -> Laptop/PC',
  $q$select category from services where service_no = 'U21-02'$q$, 'Laptop/PC');
select uji_teks('Laptop/PC tetap',
  $q$select category from services where service_no = 'U21-03'$q$, 'Laptop/PC');
select uji_teks('HP / Smartphone -> HP/Tablet',
  $q$select category from services where service_no = 'U21-04'$q$, 'HP/Tablet');
select uji_teks('HP/Tablet tetap',
  $q$select category from services where service_no = 'U21-05'$q$, 'HP/Tablet');
select uji_teks('Printer tetap',
  $q$select category from services where service_no = 'U21-06'$q$, 'Printer');
select uji_teks('Elektronik tetap',
  $q$select category from services where service_no = 'U21-07'$q$, 'Elektronik');
select uji_teks('Lainnya tidak disentuh',
  $q$select category from services where service_no = 'U21-08'$q$, 'Lainnya');
select uji_teks('Huruf kecil dan spasi di tepi ikut disatukan',
  $q$select category from services where service_no = 'U21-09'$q$, 'Laptop/PC');
select uji_teks('Kategori kosong tidak disentuh',
  $q$select category from services where service_no = 'U21-10'$q$, '');
select uji_teks('Tiket Batal ikut disatukan',
  $q$select category || '/' || status from services where service_no = 'U21-01'$q$, 'Laptop/PC/batal');
select uji_teks('Tiket sebelum migrasi (NS-0001) tanpa kategori tetap kosong',
  $q$select coalesce(category, '<null>') from services where service_no = 'NS-0001'$q$, '');
-- [/hanya-saat-migrasi]

-- ---------- B. hanya kategori yang berubah ----------
select uji_teks('Jumlah tiket sama',
  format($q$select (select count(*) from services)::text$q$), :'jumlah_sebelum');
select uji_teks('Jumlah uang (final_cost) sama',
  $q$select sum(final_cost)::text from services$q$, :'uang_sebelum');
select uji_teks('Semua kolom selain category identik dengan sebelum migrasi',
  $q$select count(*)::text from services s join sebelum b using (id) where to_jsonb(s) - 'category' is distinct from b.isi$q$, '0');

-- ---------- C. keadaan akhir: hanya ejaan baku (+ Lainnya dan kosong) ----------
-- [hanya-saat-migrasi] tiket uji dibuat sebelum migrasi; di keadaan akhir migrasinya sudah lewat sebelum tiketnya ada
select uji_teks('Ejaan yang tersisa di tiket uji hanya yang baku',
  $q$select string_agg(c, ',' order by c collate "C") from (select distinct category as c from services where service_no like 'U21-%') x$q$,
  ',Elektronik,HP/Tablet,Lainnya,Laptop/PC,Printer');
select uji_teks('Laptop/PC kini 4 tiket, HP/Tablet 2',
  $q$select (select count(*) from services where category = 'Laptop/PC' and service_no like 'U21-%') || '/' ||
            (select count(*) from services where category = 'HP/Tablet' and service_no like 'U21-%')$q$, '4/2');

-- [/hanya-saat-migrasi]

-- ---------- D. idempoten: penerapan ulang tidak mengubah apa pun ----------
-- [hanya-saat-migrasi] memasang ulang berkas migrasi hanya bermakna saat berkasnya dimuat
create temp table sesudah as select id, to_jsonb(s) as isi from services s;
\i /tmp/0121_satukan_kategori_tiket.sql
select uji_teks('Penerapan kedua tidak mengubah satu baris pun',
  $q$select count(*)::text from services s join sesudah a using (id) where to_jsonb(s) is distinct from a.isi$q$, '0');

-- [/hanya-saat-migrasi]

-- ---------- E. tiket baru dengan ejaan lain tidak diubah oleh migrasi yang sudah lewat ----------
insert into services (id, org_id, service_no, device, customer_name, status, category)
values ('d3000000-0000-4000-8000-0000000000ff', current_setting('uji.org')::uuid, 'U21-99', 'Laptop baru', 'Pak Budi', 'diterima', 'Netbook');
select uji_teks('Ejaan tak dikenal dibiarkan (bukan urusan migrasi)',
  $q$select category from services where service_no = 'U21-99'$q$, 'Netbook');

do $$ begin raise notice 'UJI 0121 LULUS'; end $$;
rollback;
