-- 0123 — Alasan wajib untuk tiket Lunas dengan biaya final Rp 0 (Nuara L-101).
--
-- Keputusan Pemilik P48 (PRD F-07.10, AFD F-07):
--   - Tiket yang MENJADI Lunas dengan biaya final Rp 0, atau tiket Lunas yang dikoreksi ke
--     Rp 0 lewat Koreksi Biaya, wajib punya alasan tertulis. Selesai Rp 0 tidak dijaga di
--     sini: uang "tidak masuk" baru dibukukan saat Lunas.
--   - Alasan = kolom `reason` pada entri riwayat TERAKHIR yang baru ditambahkan (pola 0108 dan
--     0111). Tanpa kolom baru dan tanpa mengubah tanda tangan settle_service atau
--     correct_service_cost: keduanya menulis tiket lewat UPDATE, jadi pemicu ini menjaga
--     kedua jalur sekaligus, juga tulis langsung ke tabel.
--   - Tiket klaim garansi dikecualikan (Rp 0 memang wajar, PRD F-07.10).
--   - Tiket lama yang sudah Lunas Rp 0 tanpa alasan tidak diubah dan tidak diblokir: pemicu
--     hanya bereaksi pada perpindahan MENUJU Lunas Rp 0 atau penurunan biaya KE Rp 0
--     (isi alasan tiket lama: L-104). Menulis ulang tiket itu untuk hal lain tetap bebas.
--   - Bundel aplikasi lama yang melunasi Rp 0 tanpa alasan ditolak server setelah migrasi ini;
--     bundel baru bekerja dengan atau tanpa migrasi ini, jadi urutan rilis bebas.
--
-- Tanpa JWT (service_role, migrasi, pemulihan cadangan lewat INSERT): tak dibatasi.
-- Idempoten.

create or replace function services_validate_zero_cost()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if new.status::text = 'lunas'
     and coalesce(new.final_cost, 0) = 0
     and new.warranty_claim_of is null
     and (old.status::text <> 'lunas' or coalesce(old.final_cost, 0) <> 0) then
    if jsonb_array_length(coalesce(new.history, '[]'::jsonb)) <= jsonb_array_length(coalesce(old.history, '[]'::jsonb))
       or btrim(coalesce(new.history -> -1 ->> 'reason', '')) = '' then
      raise exception 'Isi alasan biaya Rp 0.';
    end if;
  end if;
  return new;
end;
$$;

-- Berawalan services_validate_ seperti penjaga serah dan diskon: jalan sesudah
-- services_guard_integrity dan services_guard_staff (urutan trigger = abjad), sehingga Teknisi
-- di tiket orang lain tetap mendapat pesan penugasan, bukan pesan alasan.
drop trigger if exists services_validate_zero_cost on services;
create trigger services_validate_zero_cost
  before update on services
  for each row execute function services_validate_zero_cost();
