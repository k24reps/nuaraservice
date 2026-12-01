-- 0111 — Serah dengan sisa tagihan (Nuara L-74b).
--
-- Keputusan Pemilik P23.4 dan P24 (PRD F-07.5, AFD F-07):
--   - Unit tiket Selesai yang masih punya sisa tagihan (biaya final - diskon - DP > 0)
--     boleh diserahkan Admin atau Pemilik, tetapi dengan alasan wajib yang tercatat.
--     Menggantikan "Minta izin Pemilik" (P18.2): tanpa antre izin.
--   - Tiket Lunas (sisa 0), Dibatalkan (tidak dikunci, P18.4), dan Selesai yang sisanya
--     sudah nol tidak butuh alasan. Membatalkan tanda ambil tidak butuh alasan.
--
-- Alasan = kolom `reason` pada entri riwayat TERAKHIR yang baru ditambahkan (pola 0108).
-- Hanya penjaga baru; tidak mengubah kolom. Tanpa JWT (service_role, migrasi): tak dibatasi.
-- Idempoten.

create or replace function services_validate_handover()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_due numeric;
begin
  if auth.uid() is null then
    return new;
  end if;

  if not coalesce(old.picked_up, false)
     and coalesce(new.picked_up, false)
     and new.status::text = 'selesai' then
    v_due := greatest(
      0,
      coalesce(new.final_cost, 0) - coalesce(new.discount, 0) - coalesce(new.down_payment, 0)
    );
    if v_due > 0 then
      if jsonb_array_length(coalesce(new.history, '[]'::jsonb)) <= jsonb_array_length(coalesce(old.history, '[]'::jsonb))
         or btrim(coalesce(new.history -> -1 ->> 'reason', '')) = '' then
        raise exception 'Isi alasan serah dengan sisa tagihan.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Namanya berawalan services_validate_ seperti penjaga diskon dan estimasi: jalan sesudah
-- services_guard_integrity dan services_guard_staff (urutan trigger = abjad), sehingga Teknisi
-- di tiket orang lain tetap mendapat pesan penugasan, bukan pesan alasan.
drop trigger if exists services_validate_handover on services;
create trigger services_validate_handover
  before update on services
  for each row execute function services_validate_handover();
