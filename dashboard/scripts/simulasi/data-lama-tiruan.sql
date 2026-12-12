-- Data lama TIRUAN untuk uji alat penyesuaian data lama (L-104). Dijalankan sesudah semua migrasi dan
-- satu-toko.sql, sebagai superuser (tanpa JWT, seperti SQL Editor Supabase). Semua nama dan angka karangan;
-- tidak ada data produksi. Setiap tiket mewakili satu kasus yang diperiksa periksa-data-lama.sql:
--
--   NS-1001 Laptop Asus, keluhan = potongan chip           -> merek Asus, dua jenis kerusakan, jenis part Keyboard
--   NS-1002 HP Samsung, baris part kedua (urutan 2)        -> merek Samsung, jenis LCD, jenis part LCD
--   NS-1003 "HP Samsung J2" (HP = handphone, bukan merek)  -> Samsung; nama part memuat apostrof dan tanda kutip
--   NS-1004 Laptop tanpa merek di perangkat                -> ragu; Pemilik mengisi merek "asus" (huruf kecil)
--   NS-1005 TV LG (kategori "Elektronik")                  -> merek LG, jenis "TV mati total"
--   NS-1006 Printer Epson, tanpa chip yang cocok           -> merek Epson saja
--   NS-1007 Printer Canon, keluhan = chip kustom           -> merek Canon, jenis kustom
--   NS-1008 sudah lengkap (merek, jenis, jenis part)       -> TIDAK BOLEH berubah
--   NS-1009 Lunas Rp 0 tanpa alasan di Backup              -> sebelum SQL jalan, staf mengisi alasan di aplikasi: tidak diberi catatan ganda
--   NS-1010 Lunas Rp 0 klaim garansi                       -> tidak disentuh
--   NS-1011 Lunas Rp 0 yang sudah punya alasan             -> tidak disentuh
--   NS-1012 Selesai (belum Lunas) Rp 0                     -> tidak disentuh
--   NS-1013 Lunas Rp 0, dikeluarkan Pemilik dari daftar    -> tidak disentuh
--   NS-1014 Laptop Toshiba, dua baris part                 -> Port charger (otomatis) dan "Jasa luar" (diisi Pemilik)
--   NS-1015 sudah dihapus-lunak                            -> tidak disentuh dan tidak masuk usulan
--   NS-1016 Lunas Rp 0 tanpa alasan                        -> dapat satu catatan alasan lama
--
-- Balapan: runner mengubah NS-1001 (merek diisi di aplikasi), NS-1002 (jenis part baris 2 diisi) dan NS-1009
-- (alasan Rp 0 ditulis) SESUDAH Backup dan SEBELUM SQL diterapkan; skrip hanya boleh mengisi yang masih kosong.

update organizations set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
  'complaintTemplatesByCategory', jsonb_build_object(
    'HP/Tablet', jsonb_build_array('LCD/touchscreen pecah atau blank', 'Baterai boros atau kembung', 'Port charger tidak masuk', 'Bootloop atau restart sendiri'),
    'Elektronik', jsonb_build_array('TV mati total', 'TV ada suara tapi tidak ada gambar', 'TV layar bergaris', 'Mesin cuci bermasalah (modul/kelistrikan)', 'Kulkas bermasalah (modul/kelistrikan)'),
    'Printer', jsonb_build_array('Kertas macet', 'Tinta tidak keluar')
  )
);

insert into wallets (id, org_id, name, balance)
select 'd0000000-0000-4000-8000-000000000001', id, 'Kas Toko', 5000000 from organizations;

insert into expenses (id, org_id, date, category, amount, wallet_id, description)
select e.id, o.id, '2026-11-20', 'Modal servis', e.amt, 'd0000000-0000-4000-8000-000000000001', e.ket
from organizations o,
  (values
    ('e0000000-0000-4000-8000-000000000001'::uuid, 120000, 'Keyboard Asus X441'),
    ('e0000000-0000-4000-8000-000000000002'::uuid, 450000, 'LCD Samsung A52 incell'),
    ('e0000000-0000-4000-8000-000000000003'::uuid, 60000, 'Port charger J2'),
    ('e0000000-0000-4000-8000-000000000004'::uuid, 85000, 'Port charger Toshiba'),
    ('e0000000-0000-4000-8000-000000000005'::uuid, 40000, 'Biaya jasa luar')
  ) as e(id, amt, ket);

insert into inventory_items (id, org_id, name, category, sku, stock, min_stock, cost_price, sell_price)
select i.id, o.id, i.nama, i.kat, i.sku, i.stok, i.minim, i.modal, i.jual
from organizations o,
  (values
    ('f0000000-0000-4000-8000-000000000001'::uuid, 'Casing HP universal', 'Casing', 'CS-1', 7, 0, 0, 35000),
    ('f0000000-0000-4000-8000-000000000002'::uuid, 'Baterai Samsung A52', 'Baterai', 'BT-1', 3, 2, 90000, 150000),
    ('f0000000-0000-4000-8000-000000000003'::uuid, 'Kabel data type C', 'Kabel', 'KB-1', 12, 3, 0, 25000)
  ) as i(id, nama, kat, sku, stok, minim, modal, jual);

-- history kosong dan brand '' / damage_types '[]' = bentuk tiket sebelum 0122 dan 0102+.
insert into services (id, org_id, service_no, category, device, complaint, status, final_cost, down_payment, spareparts, history, warranty_claim_of, created_at, deleted_at)
select t.id, o.id, t.no, t.kat, t.dev, t.keluhan, t.st::service_status, t.biaya, t.dp, t.part::jsonb, t.riwayat::jsonb, t.klaim, t.dibuat::timestamptz, t.hapus::timestamptz
from organizations o,
  (values
    ('60000000-0000-4000-8000-000000000011'::uuid, 'NS-1001', 'Laptop/PC', 'Asus Vivobook X441', 'Keyboard rusak, Baterai drop', 'lunas', 350000, 100000,
      '[{"itemId":null,"name":"Keyboard Asus X441","qty":1,"costPrice":120000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":"e0000000-0000-4000-8000-000000000001","walletId":"d0000000-0000-4000-8000-000000000001"}]',
      '[]', null::uuid, '2026-11-20 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000012'::uuid, 'NS-1002', 'HP/Tablet', 'Samsung Galaxy A52', 'LCD pecah', 'lunas', 300000, 0,
      '[{"itemId":"f0000000-0000-4000-8000-000000000001","name":"Casing HP universal","qty":1,"costPrice":0,"sellPrice":35000,"deducted":true,"kind":"inventory"},{"itemId":null,"name":"LCD Samsung A52 incell","qty":1,"costPrice":450000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":"e0000000-0000-4000-8000-000000000002","walletId":"d0000000-0000-4000-8000-000000000001"}]',
      '[]', null, '2026-11-21 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000013'::uuid, 'NS-1003', 'HP/Tablet', 'HP Samsung J2', 'gak bisa ngecas', 'selesai', 150000, 0,
      '[{"itemId":null,"name":"Port charger J2 Pak Dodi''s \"ori\"","qty":1,"costPrice":60000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":"e0000000-0000-4000-8000-000000000003","walletId":"d0000000-0000-4000-8000-000000000001"}]',
      '[]', null, '2026-11-22 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000014'::uuid, 'NS-1004', 'Laptop/PC', 'Laptop', 'lemot dan panas', 'diterima', 0, 0, '[]', '[]', null, '2026-11-23 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000015'::uuid, 'NS-1005', 'Elektronik', 'TV LG 43 inch', 'mati total', 'pengerjaan', 0, 0, '[]', '[]', null, '2026-11-24 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000016'::uuid, 'NS-1006', 'Printer', 'Epson L3110', 'tidak mau narik kertas', 'diagnosa', 0, 0, '[]', '[]', null, '2026-11-25 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000017'::uuid, 'NS-1007', 'Printer', 'Canon Pixma G2010', 'Tinta tidak keluar', 'diterima', 0, 0, '[]', '[]', null, '2026-11-26 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000018'::uuid, 'NS-1008', 'HP/Tablet', 'Samsung A12', 'Baterai boros atau kembung', 'lunas', 200000, 0,
      '[{"itemId":null,"name":"Baterai A12","qty":1,"costPrice":90000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":null,"partType":"Baterai"}]',
      '[]', null, '2026-11-27 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000019'::uuid, 'NS-1009', 'Laptop/PC', 'Laptop Lenovo', 'Upgrade SSD atau RAM', 'lunas', 0, 0, '[]', '[{"at":"2026-11-28T03:00:00Z","status":"lunas","by":"","byName":"Sari Dewi","note":"Lunas","internal":false}]', null, '2026-11-28 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000020'::uuid, 'NS-1010', 'Laptop/PC', 'Laptop Lenovo', 'Garansi servis ulang', 'lunas', 0, 0, '[]', '[]', '60000000-0000-4000-8000-000000000011'::uuid, '2026-11-29 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000021'::uuid, 'NS-1011', 'Laptop/PC', 'Laptop Acer', 'Keyboard rusak', 'lunas', 0, 0, '[]', '[{"at":"2026-11-30T03:00:00Z","status":"edit","by":"","byName":"Sari Dewi","note":"Biaya final Rp 0: servis ulang gratis","internal":true,"reason":"servis ulang gratis"}]', null, '2026-11-30 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000022'::uuid, 'NS-1012', 'Laptop/PC', 'Laptop Dell', 'Mati total', 'selesai', 0, 0, '[]', '[]', null, '2026-12-01 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000023'::uuid, 'NS-1013', 'Laptop/PC', 'Laptop Axioo', 'Bersihkan debu', 'lunas', 0, 0, '[]', '[]', null, '2026-12-02 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000024'::uuid, 'NS-1014', 'Laptop/PC', 'Laptop Toshiba Satellite', 'Mati total atau black screen', 'lunas', 400000, 0,
      '[{"itemId":null,"name":"Port charger Toshiba","qty":1,"costPrice":85000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":"e0000000-0000-4000-8000-000000000004","walletId":"d0000000-0000-4000-8000-000000000001"},{"itemId":null,"name":"Biaya jasa luar","qty":1,"costPrice":40000,"sellPrice":0,"deducted":true,"kind":"manual","expenseId":"e0000000-0000-4000-8000-000000000005","walletId":"d0000000-0000-4000-8000-000000000001"}]',
      '[]', null, '2026-12-03 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000026'::uuid, 'NS-1016', 'Laptop/PC', 'Laptop MSI Modern', 'Keyboard rusak', 'lunas', 0, 0, '[]', '[]', null, '2026-12-06 03:00:00+00', null),
    ('60000000-0000-4000-8000-000000000025'::uuid, 'NS-1015', 'Laptop/PC', 'Laptop Dell Inspiron', 'Keyboard rusak', 'diterima', 0, 0, '[]', '[]', null, '2026-12-04 03:00:00+00', '2026-12-05 03:00:00+00')
  ) as t(id, no, kat, dev, keluhan, st, biaya, dp, part, riwayat, klaim, dibuat, hapus);

-- NS-1008 sudah lengkap: merek dan jenis kerusakan terisi.
update services set brand = 'Samsung', damage_types = '["Baterai boros atau kembung"]'::jsonb
where id = '60000000-0000-4000-8000-000000000018';

select count(*) as tiket_lama_tiruan from services where service_no like 'NS-10%';
