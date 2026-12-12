-- 0122 (Nuara L-99): merek dan jenis kerusakan saat unit diterima.
--
-- Analisis servis 12 Sep s.d. 12 Des 2026: 28% tiket tak bisa dikelompokkan dari teks keluhan, dan
-- merek hanya terselip di dalam `device` ("Samsung Galaxy A52"). Dua kolom baru di `services`:
--   brand        merek di kolom sendiri. `device` tetap satu tulisan lengkap untuk daftar, nota, WA, dan
--                pencarian; merek hanya bahan pengelompokan Laporan.
--   damage_types jenis kerusakan yang dipilih staf saat unit diterima, array teks (pola `jsonb` sama
--                dengan `spareparts`, bukan `text[]`).
-- Kewajiban mengisi merek per jenis perangkat ada di Pengaturan (settings.brandRequiredCategories) dan
-- ditegakkan form, bukan server: tiket lama dan impor tak punya merek, dan itu sah.
--
-- Tiket yang sudah ada otomatis berisi merek '' dan jenis kerusakan []; tak ada baris yang diubah selain
-- kedua kolom baru itu. Pengisian merek dari tulisan `device` lama adalah langkah L-104 (usulan dicek
-- Pemilik dulu, dijalankan Pemilik setelah backup), bukan migrasi ini.
-- Idempoten: kolom `if not exists`, batas dan pemicu dibuat ulang.

alter table services add column if not exists brand text not null default '';
alter table services add column if not exists damage_types jsonb not null default '[]'::jsonb;

alter table services drop constraint if exists services_brand_len;
alter table services add constraint services_brand_len check (char_length(brand) <= 60);

alter table services drop constraint if exists services_damage_types_shape;
alter table services add constraint services_damage_types_shape
  check (jsonb_typeof(damage_types) = 'array' and jsonb_array_length(damage_types) <= 12);

-- Cadangan yang dibuat SEBELUM migrasi ini tak punya kunci brand/damage_types. `restore_org_data` membaca
-- tiap baris lewat jsonb_populate_record, yang mengisi kunci yang hilang dengan NULL (bukan nilai awal
-- kolom), sehingga pemulihan cadangan lama gagal di `not null`. Pemicu BEFORE berjalan sebelum pemeriksaan
-- not null, jadi NULL diganti nilai awalnya di sini.
create or replace function services_fill_intake_defaults()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.brand := coalesce(new.brand, '');
  new.damage_types := coalesce(new.damage_types, '[]'::jsonb);
  return new;
end;
$$;

drop trigger if exists services_fill_intake_defaults on services;
create trigger services_fill_intake_defaults
  before insert on services
  for each row execute function services_fill_intake_defaults();
