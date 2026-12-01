-- 0113 — Penanda "link tracking sudah dikirim" (Nuara L-76).
--
-- Keputusan Pemilik P18.9 dan P26.1 (PRD F-05.4, AFD F-05): tiket yang pesan "Diterima"-nya
-- belum dikirim lewat aplikasi diberi penanda "Link belum dikirim" di detail dan kartu Beranda.
--
--   - `services.link_sent_at`: terisi saat pesan Diterima tercatat. Hanya Admin atau Pemilik yang
--     bisa mengisinya, satu kali (null -> waktu), dan waktunya SELALU dari server.
--   - Tiket baru dari klien selalu mulai kosong (klien tak bisa menyatakan "sudah dikirim").
--   - Tiket yang sudah ada saat migrasi dianggap sudah dikabari (data lama): tanpa itu kartu
--     Beranda memuat seluruh tiket lama. Hanya berlaku saat kolom dibuat pertama kali.
--   - Tanpa JWT (service_role, migrasi, impor): tak dibatasi.
--
-- Catatan pengiriman (jenis pesan, staf, waktu) ada di riwayat internal tiket, bukan di sini;
-- kolom ini hanya menjawab "sudah pernah dikirim?" tanpa memuat riwayat di daftar tiket.
-- Idempoten.

-- Data lama dianggap sudah dikabari, tetapi HANYA saat kolomnya baru dibuat. Menjalankan ulang
-- migrasi ini kelak tidak boleh menandai tiket baru yang memang belum dikirimi link sebagai terkirim.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'services' and column_name = 'link_sent_at'
  ) then
    alter table services add column link_sent_at timestamptz;
    update services set link_sent_at = created_at;
  end if;
end $$;

create or replace function services_validate_link_sent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.link_sent_at := null;
    return new;
  end if;

  if old.link_sent_at is not null then
    -- Sekali tercatat, tak berubah dan tak bisa dikosongkan.
    new.link_sent_at := old.link_sent_at;
  elsif new.link_sent_at is not null then
    if not is_org_manager(new.org_id) then
      raise exception 'Hanya Admin atau Pemilik yang bisa mencatat pengiriman link.';
    end if;
    new.link_sent_at := now();
  end if;
  return new;
end;
$$;

-- Berawalan services_validate_ seperti penjaga lain: jalan sesudah services_guard_staff, sehingga
-- Teknisi di tiket orang lain tetap mendapat pesan penugasan.
drop trigger if exists services_validate_link_sent on services;
create trigger services_validate_link_sent
  before insert or update on services
  for each row execute function services_validate_link_sent();
