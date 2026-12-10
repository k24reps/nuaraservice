-- 0121 (Nuara L-90): satukan ejaan kategori tiket lama ke daftar pilihan form.
--
-- `services.category` adalah teks bebas per tiket. Tiket hasil impor dan tiket lama memakai ejaan
-- yang tidak ada di daftar pilihan form (Pengaturan > Operasional), sehingga Laporan > Laba per
-- Kategori (`category_profit`, 0118) memecah satu jenis perangkat menjadi beberapa baris.
--
-- Pemetaan diputuskan Pemilik 2026-12-10 (P36), mengikuti daftar pilihan produksi
-- ["Laptop/PC", "HP/Tablet", "Printer", "Elektronik"]:
--   Laptop, PC / Komputer, Laptop/PC  -> Laptop/PC
--   HP / Smartphone, HP/Tablet        -> HP/Tablet
--   Printer, Elektronik               -> tetap (hanya huruf besar/kecilnya dibakukan)
-- Kategori lain (Lainnya, kosong, ejaan yang tak dikenal) tidak disentuh.
--
-- Hanya kolom `category` yang diubah. Uang, stok, riwayat, dan status tidak disentuh.
-- Pencocokan ignore huruf besar/kecil dan spasi di tepi, sama seperti `category_profit` (trim).
-- Idempoten: pada penerapan kedua tak ada baris yang cocok lagi selain yang sudah baku, dan
-- `is distinct from` mencegah menulis ulang baris yang sudah benar.

update services s
set category = m.baku
from (values
  ('laptop',          'Laptop/PC'),
  ('pc / komputer',   'Laptop/PC'),
  ('laptop/pc',       'Laptop/PC'),
  ('hp / smartphone', 'HP/Tablet'),
  ('hp/tablet',       'HP/Tablet'),
  ('printer',         'Printer'),
  ('elektronik',      'Elektronik')
) as m(lama, baku)
where lower(btrim(s.category)) = m.lama
  and s.category is distinct from m.baku;
