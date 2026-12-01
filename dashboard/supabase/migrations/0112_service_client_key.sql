-- 0112 — Penanda form untuk tiket baru (Nuara L-75).
--
-- Keputusan Pemilik P18.40 (PRD F-01.11): "Coba lagi" saat koneksi putus tidak boleh membuat
-- tiket ganda. Satu form tiket baru membawa SATU penanda (`client_key`) yang dipakai ulang di
-- setiap percobaan simpan. Server menolak penanda kembar di toko yang sama (unique violation),
-- dan klien yang menerima penolakan itu mengambil tiket yang sudah ada alih-alih membuat yang baru.
--
--   - Hanya kolom dan indeks; kolom boleh kosong (tiket lama, klaim garansi, impor).
--   - Penanda hanya bisa diisi saat tiket dibuat: update dari klien tidak mengubahnya.
--   - Tanpa JWT (service_role, migrasi, impor): tak dibatasi.
--
-- Idempoten.

alter table services add column if not exists client_key text;

alter table services drop constraint if exists services_client_key_len;
alter table services
  add constraint services_client_key_len
  check (client_key is null or char_length(client_key) between 8 and 64);

-- Satu penanda = satu tiket per toko. Parsial: tiket tanpa penanda tak saling bentrok.
create unique index if not exists uq_services_client_key
  on services (org_id, client_key)
  where client_key is not null;

create or replace function services_keep_client_key()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.client_key := old.client_key;
  end if;
  return new;
end;
$$;

drop trigger if exists services_keep_client_key on services;
create trigger services_keep_client_key
  before update on services
  for each row execute function services_keep_client_key();
