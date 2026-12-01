-- 0107 — Persetujuan estimasi, tiket Express, dan urutan tahap (Nuara L-72).
--
-- Keputusan Pemilik P18.5, P18.15, P18.41 dan P20 (PRD F-02.1, F-03.1 s.d.
-- F-03.7, F-01.7):
--   - Pelanggan menyetujui atau menolak estimasi; keputusannya dicatat (siapa
--     dan kapan, stempel dari SERVER). Pengerjaan dan Tunggu part terkunci
--     sampai Disetujui, kecuali tiket Express.
--   - Konfirmasi biaya wajib dilalui tiket Biasa. Selesai hanya dari Pengerjaan.
--     Diagnosa dan Tunggu part boleh dilewati.
--   - Jenis tiket Express dipilih saat tiket dibuat dan tidak bisa diubah:
--     persetujuan lisan tercatat otomatis, boleh langsung ke Pengerjaan.
--   - Klaim garansi (estimasi Rp0) otomatis Disetujui.
--   - Estimasi yang sudah Disetujui tidak bisa diubah; selisih biaya masuk ke
--     biaya final saat Selesai.
--
-- Cermin di klien: lib/business/services.ts (urutan tahap) dan staffAccess.
-- Mundur tahap oleh Admin/Pemilik (F-02.4) dikerjakan di L-72b.
-- Idempoten. Hanya menambah kolom.

-- ---------- A. kolom ----------
alter table services add column if not exists is_express boolean not null default false;
alter table services add column if not exists estimate_decision text;
alter table services add column if not exists estimate_decided_at timestamptz;
alter table services add column if not exists estimate_decided_by uuid references memberships(id) on delete set null;
alter table services add column if not exists estimate_decided_by_name text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'services_estimate_decision_check') then
    alter table services
      add constraint services_estimate_decision_check
      check (estimate_decision is null or estimate_decision in ('disetujui', 'ditolak'));
  end if;
end $$;

-- Tiket yang sudah melewati Konfirmasi sebelum migrasi ini dianggap disetujui,
-- supaya "buka lagi" dari Selesai dan Tunggu part tetap jalan. Trigger pengguna
-- dimatikan sebentar: ini pembaruan massal oleh migrasi, bukan perubahan tiket.
alter table services disable trigger user;
update services
   set estimate_decision = 'disetujui',
       estimate_decided_at = coalesce(updated_at, now()),
       estimate_decided_by_name = 'Data lama'
 where estimate_decision is null
   and status in ('tunggu', 'pengerjaan', 'selesai', 'lunas');
alter table services enable trigger user;

-- ---------- B. tiket baru: jenis, tahap awal, keputusan awal ----------
create or replace function services_estimate_defaults()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_name text;
begin
  -- Hanya tiket Express dan klaim garansi lahir sudah Disetujui. Klien tidak
  -- bisa menyetujui tiket Biasa sebelum tiketnya ada.
  if new.is_express or new.warranty_claim_of is not null then
    new.estimate_decision := 'disetujui';
  elsif auth.uid() is not null then
    new.estimate_decision := null;
  end if;

  if new.estimate_decision is null then
    new.estimate_decided_at := null;
    new.estimate_decided_by := null;
    new.estimate_decided_by_name := '';
  elsif auth.uid() is not null or new.estimate_decided_at is null then
    select m.id, m.name into v_id, v_name
      from memberships m
     where m.user_id = auth.uid() and m.org_id = new.org_id and m.active and m.deleted_at is null
     limit 1;
    new.estimate_decided_at := now();
    new.estimate_decided_by := v_id;
    new.estimate_decided_by_name := coalesce(v_name, '');
  end if;

  -- Tiket baru dari klien mulai di Diterima; hanya Express boleh langsung
  -- Pengerjaan. service_role, migrasi, dan RPC definer (impor, pulihkan) bebas.
  if current_user = 'authenticated'
     and not (new.status = 'diterima' or (new.is_express and new.status = 'pengerjaan')) then
    raise exception 'Tiket baru harus dimulai dari tahap Diterima (Express: Pengerjaan).';
  end if;
  return new;
end;
$$;

drop trigger if exists services_estimate_defaults on services;
create trigger services_estimate_defaults
  before insert on services
  for each row execute function services_estimate_defaults();

-- ---------- C. keputusan estimasi dan estimasi yang terkunci ----------
create or replace function services_validate_estimate()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_name text;
begin
  -- Tanpa JWT (service_role, migrasi, cron): tidak dibatasi.
  if auth.uid() is null then
    return new;
  end if;

  if new.is_express is distinct from old.is_express then
    raise exception 'Jenis tiket tidak bisa diubah sesudah tiket dibuat.';
  end if;

  if new.estimate_decision is distinct from old.estimate_decision then
    if new.estimate_decision is null then
      raise exception 'Keputusan estimasi tidak bisa dihapus.';
    end if;
    if not (old.status = 'konfirmasi' and new.status = 'konfirmasi') then
      raise exception 'Keputusan estimasi hanya bisa diubah selama tiket di Konfirmasi biaya.';
    end if;
    -- Stempel dari server: siapa dan kapan tidak bisa dipalsukan klien.
    select m.id, m.name into v_id, v_name
      from memberships m
     where m.user_id = auth.uid() and m.org_id = new.org_id and m.active and m.deleted_at is null
     limit 1;
    new.estimate_decided_at := now();
    new.estimate_decided_by := v_id;
    new.estimate_decided_by_name := coalesce(v_name, '');
  else
    new.estimate_decided_at := old.estimate_decided_at;
    new.estimate_decided_by := old.estimate_decided_by;
    new.estimate_decided_by_name := old.estimate_decided_by_name;
  end if;

  if old.estimate_decision = 'disetujui'
     and new.estimate_cost is distinct from old.estimate_cost then
    raise exception 'Estimasi sudah disetujui. Selisih biaya diisi di biaya final saat Selesai.';
  end if;
  return new;
end;
$$;

-- Nama dipilih agar trigger ini berjalan SESUDAH services_guard_staff (urutan
-- trigger = urutan abjad): kepemilikan tiket diperiksa lebih dulu, jadi Teknisi
-- yang menyentuh tiket orang lain mendapat pesan penugasan, bukan pesan keputusan.
drop trigger if exists services_validate_estimate on services;
create trigger services_validate_estimate
  before update on services
  for each row execute function services_validate_estimate();

-- ---------- D. urutan tahap ----------
-- Selebihnya sama persis dengan 0089. Yang berubah: tabel transisi (Selesai
-- hanya dari Pengerjaan; Konfirmasi biaya wajib untuk tiket Biasa; Express boleh
-- Diterima atau Diagnosa langsung ke Pengerjaan), kunci persetujuan, dan pesan
-- penolakan yang menyebut syaratnya (AFD F-02).
create or replace function services_guard_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status
     and new.status in ('lunas', 'batal')
     and auth.uid() is not null
     and not is_org_manager(new.org_id) then
    raise exception 'Hanya owner/admin yang bisa melunasi atau membatalkan tiket';
  end if;

  if current_user <> 'authenticated' then
    return new;
  end if;

  new.down_payment := old.down_payment;
  if old.status in ('lunas', 'batal') then
    new.final_cost := old.final_cost;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('lunas', 'batal') then
      raise exception 'Lunas dan Batal hanya lewat tombol pelunasan/pembatalan. Muat ulang halaman lalu coba lagi.';
    end if;

    if not (
      (old.status, new.status) in (
        ('diterima', 'diagnosa'), ('diterima', 'konfirmasi'),
        ('diagnosa', 'konfirmasi'),
        ('konfirmasi', 'tunggu'), ('konfirmasi', 'pengerjaan'),
        ('tunggu', 'pengerjaan'),
        ('pengerjaan', 'tunggu'), ('pengerjaan', 'selesai'),
        ('selesai', 'pengerjaan')
      )
      or (new.is_express and (old.status, new.status) in (('diterima', 'pengerjaan'), ('diagnosa', 'pengerjaan')))
    ) then
      if new.status = 'selesai' and old.status in ('diterima', 'diagnosa', 'konfirmasi', 'tunggu') then
        raise exception 'Selesai hanya bisa dari tahap Pengerjaan.';
      end if;
      if not new.is_express
         and old.status in ('diterima', 'diagnosa')
         and new.status in ('tunggu', 'pengerjaan') then
        raise exception 'Tiket biasa harus melewati Konfirmasi biaya dan disetujui dulu.';
      end if;
      raise exception 'Status tiket sudah berubah di perangkat lain (sekarang %). Muat ulang halaman lalu coba lagi.', old.status;
    end if;

    -- Kunci persetujuan: Pengerjaan dan Tunggu part hanya setelah Disetujui.
    if old.status in ('diterima', 'diagnosa', 'konfirmasi')
       and new.status in ('tunggu', 'pengerjaan')
       and not new.is_express
       and new.estimate_decision is distinct from 'disetujui' then
      raise exception 'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.';
    end if;
  end if;
  return new;
end;
$$;
