-- 0108 — Mundur tahap satu langkah oleh Admin dan Pemilik (Nuara L-72b).
--
-- Keputusan Pemilik P18.16 dan P21 (PRD F-02.4, AFD F-02):
--   - Admin atau Pemilik memundurkan tiket SATU langkah dari Diagnosa,
--     Konfirmasi biaya, Tunggu part, Pengerjaan, atau Selesai; Teknisi tidak
--     (termasuk "buka lagi" dari Selesai yang dulu bisa dilakukan Teknisi).
--   - Tahap sebelumnya = tahap terdekat sebelum tahap sekarang yang pernah
--     dilalui tiket menurut riwayatnya (Diterima selalu ada).
--   - Alasan wajib, tercatat di riwayat (kolom `reason` pada entri terakhir).
--   - Tiket yang sudah diambil, Lunas, dan Dibatalkan tidak bisa dimundurkan.
--   - Mundur sampai Konfirmasi biaya atau sebelumnya pada tiket Biasa MENGHAPUS
--     keputusan estimasi dan stempelnya (pelanggan menyetujui lagi, estimasi
--     bisa diubah lagi). Tiket Express tidak kehilangan persetujuan lisannya.
--
-- Selebihnya sama dengan 0107. Idempoten; tidak mengubah kolom.

-- ---------- pembantu: urutan dan nama tahap ----------
create or replace function service_stage_rank(p_status text)
returns integer
language sql
immutable
as $$
  select case p_status
    when 'diterima' then 1
    when 'diagnosa' then 2
    when 'konfirmasi' then 3
    when 'tunggu' then 4
    when 'pengerjaan' then 5
    when 'selesai' then 6
  end;
$$;

create or replace function service_stage_label(p_status text)
returns text
language sql
immutable
as $$
  select case p_status
    when 'diterima' then 'Diterima'
    when 'diagnosa' then 'Diagnosa'
    when 'konfirmasi' then 'Konfirmasi Biaya'
    when 'tunggu' then 'Tunggu Sparepart'
    when 'pengerjaan' then 'Pengerjaan'
    when 'selesai' then 'Selesai'
    else p_status
  end;
$$;

-- Tahap terdekat sebelum `p_status` yang pernah dilalui tiket (ada di riwayat),
-- atau Diterima. null bila `p_status` bukan tahap kerja atau sudah Diterima.
create or replace function service_previous_stage(p_history jsonb, p_status text)
returns text
language sql
immutable
as $$
  select c.stage
    from unnest(array['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan']) as c(stage)
   where service_stage_rank(c.stage) < service_stage_rank(p_status)
     and (
       c.stage = 'diterima'
       or exists (
         select 1 from jsonb_array_elements(coalesce(p_history, '[]'::jsonb)) e
          where e ->> 'status' = c.stage
       )
     )
   order by service_stage_rank(c.stage) desc
   limit 1;
$$;

-- Pindah ke tahap dengan urutan lebih kecil, kecuali Pengerjaan -> Tunggu part
-- (itu langkah kerja biasa: kekurangan part baru ketahuan saat dikerjakan).
create or replace function service_is_step_back(p_from text, p_to text)
returns boolean
language sql
immutable
as $$
  select service_stage_rank(p_from) is not null
     and service_stage_rank(p_to) is not null
     and service_stage_rank(p_to) < service_stage_rank(p_from)
     and not (p_from = 'pengerjaan' and p_to = 'tunggu');
$$;

-- ---------- urutan tahap: maju seperti 0107, ditambah mundur ----------
create or replace function services_guard_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_forward boolean;
  v_prev text;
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

    -- Langkah maju. ('selesai', 'pengerjaan') tidak lagi di sini: itu mundur (P21.3).
    v_forward :=
      (old.status, new.status) in (
        ('diterima', 'diagnosa'), ('diterima', 'konfirmasi'),
        ('diagnosa', 'konfirmasi'),
        ('konfirmasi', 'tunggu'), ('konfirmasi', 'pengerjaan'),
        ('tunggu', 'pengerjaan'),
        ('pengerjaan', 'tunggu'), ('pengerjaan', 'selesai')
      )
      or (new.is_express and (old.status, new.status) in (('diterima', 'pengerjaan'), ('diagnosa', 'pengerjaan')));

    if v_forward then
      -- Kunci persetujuan: Pengerjaan dan Tunggu part hanya setelah Disetujui.
      if old.status in ('diterima', 'diagnosa', 'konfirmasi')
         and new.status in ('tunggu', 'pengerjaan')
         and not new.is_express
         and new.estimate_decision is distinct from 'disetujui' then
        raise exception 'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.';
      end if;
    elsif service_is_step_back(old.status::text, new.status::text) then
      -- Mundur satu langkah: Admin/Pemilik, unit belum diambil, tahap tujuan =
      -- tahap sebelumnya menurut riwayat, dan ada alasan di entri riwayat baru.
      if not is_org_manager(new.org_id) then
        raise exception 'Hanya Admin atau Pemilik yang bisa memundurkan tahap.';
      end if;
      if old.picked_up then
        raise exception 'Tiket yang sudah diambil tidak bisa dimundurkan.';
      end if;
      v_prev := service_previous_stage(old.history, old.status::text);
      if new.status::text is distinct from v_prev then
        raise exception 'Mundur hanya satu langkah, ke %.', service_stage_label(v_prev);
      end if;
      if jsonb_array_length(coalesce(new.history, '[]'::jsonb)) <= jsonb_array_length(coalesce(old.history, '[]'::jsonb))
         or btrim(coalesce(new.history -> -1 ->> 'reason', '')) = '' then
        raise exception 'Isi alasan memundurkan tahap.';
      end if;
    else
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
  end if;
  return new;
end;
$$;

-- ---------- keputusan estimasi: dihapus saat mundur sampai Konfirmasi biaya ----------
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

  if service_is_step_back(old.status::text, new.status::text) then
    -- Mundur (sahnya diperiksa services_guard_integrity). Sampai Konfirmasi biaya
    -- atau sebelumnya: keputusan dan stempelnya dihapus, kecuali tiket Express.
    -- Mundur yang masih di Tunggu part atau Pengerjaan: keputusan tidak berubah.
    if not new.is_express and service_stage_rank(new.status::text) <= service_stage_rank('konfirmasi') then
      new.estimate_decision := null;
      new.estimate_decided_at := null;
      new.estimate_decided_by := null;
      new.estimate_decided_by_name := '';
    else
      new.estimate_decision := old.estimate_decision;
      new.estimate_decided_at := old.estimate_decided_at;
      new.estimate_decided_by := old.estimate_decided_by;
      new.estimate_decided_by_name := old.estimate_decided_by_name;
    end if;
  elsif new.estimate_decision is distinct from old.estimate_decision then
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
