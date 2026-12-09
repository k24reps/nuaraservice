-- 0120 (Nuara L-86): alasan batal sebagai kolom sendiri, supaya tampil di daftar Servis.
--
-- Permintaan Pemilik 2026-12-07 (P32.7): pada tiket Dibatalkan, slot "Perbaikan" di daftar Servis
-- yang kosong diganti alasan batal, tanpa membuka detail tiket.
--
-- Alasan batal selama ini hanya ada di `history` (catatan entri Batal terakhir), dan daftar sengaja
-- tidak memuat `history` (sekitar 78% ukuran tiap baris, 0058). Pola yang sama dengan 0059
-- (`completion_note`): kolom kecil yang membawanya ke daftar.
--
--   A. `services.cancel_reason` (teks, kosong bila tak ada alasan). Kolom WAJIB juga masuk
--      SERVICE_LIST_COLUMNS (src/data/types.ts); tes integrasi tier3e memeriksanya.
--   B. `service_cancel_reason(history)`: catatan entri Batal TERAKHIR, kosong bila catatannya hanya
--      label tahap ("Dibatalkan"). Satu-satunya sumber aturan ini; `cancelReason` di
--      lib/business/services.ts mengulanginya untuk mode lokal dan dikunci tes.
--   C. Trigger: nilainya DITURUNKAN server dari riwayat saat tiket berpindah ke Batal. Klien tidak
--      menulisnya dan tak bisa memalsukannya. Cloud membatalkan lewat RPC `cancel_service`, jadi
--      trigger (bukan klien) adalah satu-satunya tempat yang menjangkau semua jalur. Setelah Batal
--      nilainya tak berubah; di luar Batal selalu kosong. Tanpa JWT (service_role, migrasi): tak dibatasi.
--   D. Tiket Batal yang sudah ada diisi dari riwayatnya.
-- Idempoten.

alter table services add column if not exists cancel_reason text not null default '';

create or replace function service_cancel_reason(p_history jsonb)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce((
    select case
             when trim(coalesce(t.e->>'note', '')) in ('', 'Dibatalkan') then ''
             else trim(t.e->>'note')
           end
    from jsonb_array_elements(
           case when jsonb_typeof(p_history) = 'array' then p_history else '[]'::jsonb end
         ) with ordinality as t(e, i)
    where t.e->>'status' = 'batal'
    order by t.i desc
    limit 1
  ), '');
$$;

create or replace function services_validate_cancel_reason()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if new.status is distinct from 'batal' then
    new.cancel_reason := '';
  elsif tg_op = 'INSERT' or old.status is distinct from 'batal' then
    new.cancel_reason := service_cancel_reason(new.history);
  else
    new.cancel_reason := old.cancel_reason;
  end if;
  return new;
end;
$$;

-- Berawalan services_validate_ dan huruf "c" jatuh sesudah services_history_append_only (h) dan
-- services_guard_* (g): trigger ini membaca riwayat yang sudah digabung, bukan kiriman mentah klien.
drop trigger if exists services_validate_cancel_reason on services;
create trigger services_validate_cancel_reason
  before insert or update on services
  for each row execute function services_validate_cancel_reason();

-- Tiket Batal yang sudah ada. Pernyataan ini tidak menyentuh `history`, jadi penjaga append-only
-- (0058, `before update of history`) tidak ikut berjalan; tanpa JWT, penjaga lain melewatinya.
update services
set cancel_reason = service_cancel_reason(history)
where status = 'batal'
  and cancel_reason = ''
  and service_cancel_reason(history) <> '';
