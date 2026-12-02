-- 0118 (Nuara L-83): perbaikan hasil audit 2 Des 2026 atas migrasi 0105-0117.
--
-- Keputusan Pemilik 2026-12-02 (log wawancara P31): laba dan modal hanya untuk Pemilik (P31.1); link
-- lacak hanya berbentuk kode, alamat nomor urut ditutup (P31.2).
--
--   A. Trigger INSERT tiket yang dipasang 0107 dan 0113 mengira setiap INSERT ber-JWT adalah "tiket baru
--      dari klien". Akibatnya (1) upsert baris lama oleh klien ditolak di tahap selain Diterima, padahal
--      0061 dan 0106 sengaja mendukung upsert, dan (2) pemulihan cadangan (`restore_org_data`, dijalankan
--      Pemilik) menghapus keputusan estimasi beserta stempelnya dan `link_sent_at`. Kini keduanya hanya
--      berlaku untuk baris BARU yang ditulis klien langsung (`current_user = 'authenticated'`).
--   B. Penjaga diskon (0110), serah (0111), dan DP hanya memeriksa UPDATE. Tiket baru dari klien kini selalu
--      lahir tanpa diskon dan stempelnya, tanpa tanda ambil, tanpa DP (DP hanya lewat
--      `record_down_payment`), dan tanpa `completed_at`.
--   C. Mundur dari Selesai (0108) kini juga menghapus garansi di server (sebelumnya hanya klien) dan
--      mengosongkan `completed_at`, sehingga tiket yang diselesaikan ulang tercatat Selesai pada tanggal
--      penyelesaian terakhir. `services_history_append_only` hanya mengisi `completed_at` saat tiket
--      Selesai atau Lunas, dari entri Selesai TERAKHIR.
--   D. Papan Performa Teknisi Beranda (`service_summary`) menurut tanggal DIAMBIL, sama dengan Laporan
--      (P30.1, L-80). Nilai rupiah papan dan `lunas_value` hanya untuk Admin dan Pemilik.
--   E. Laba dan modal hanya untuk Pemilik (P31.1, PRD 4 dan F-12.1): `category_profit` menolak selain
--      Pemilik; piutang (`service_receivables`) dan belanja pelanggan (`customer_service_stats`) menolak
--      Teknisi. Harga modal di baris sparepart tiket masih terbaca Teknisi (utang teknis, IPD).
--   F. Permukaan publik: `track_service` (alamat nomor urut) ditutup bagi semua klien (P31.2); `fm_log`
--      dicabut dari anon dan authenticated (Supabase memberi hak eksekusi langsung ke kedua peran itu,
--      jadi `revoke ... from public` di 0076 tidak cukup).
--   G. Absensi: staf yang menulis langsung lewat REST (bukan `clock_in`/`clock_out`) tak lagi memilih jam:
--      jam masuk dan pulang diambil dari server dan tanggal harus hari ini (PRD F-10.1).
--   H. Uang: saldo akun hanya berubah lewat transaksi (RPC definer), dan pemasukan/pengeluaran tak bisa
--      ditulis klien langsung. Semua jalur cloud aplikasi sudah memakai RPC; yang tertutup adalah tulis
--      langsung lewat API (mis. Admin menyetel saldo -500.000). Akun baru boleh lahir dengan saldo awal
--      >= 0 (wizard toko).
--   I. Uang integer rupiah: CHECK pada kolom uang tiket, pemasukan, pengeluaran, dan saldo akun
--      (NOT VALID: baris lama tidak diperiksa ulang, tulisan baru wajib bulat).
--   J. Pencarian tiket dari nomor WA lewat RPC POST `service_ids_by_phone`, dengan bentuk nomor diseragamkan
--      (08xx dan 628xx sama). Sebelumnya pola `ilike` di URL GET: nomor lokal tak pernah cocok dengan
--      nomor 628xx (L-75), dan digit nomor tercatat di log URL API.
--   K. Pemulihan cadangan membawa kode lacak tiket (`service_tracking`): QR nota tetap hidup sesudah
--      pemulihan ke database baru. Cadangan otomatis kini juga memuat nomor WA dan kode lacak.
--   L. Nomor WA pelanggan dibuang dari `meta` catatan Log Aktivitas lama (Tambah/Ubah pelanggan).
--
-- Idempoten.

-- ---------- A. tiket baru: jenis, tahap awal, keputusan awal (0107) ----------
create or replace function services_estimate_defaults()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_name text;
begin
  -- Upsert ke baris yang sudah ada melewati trigger INSERT lebih dulu, lalu jatuh ke UPDATE yang
  -- dijaga trigger UPDATE (pola 0061, 0106). Hanya baris yang benar-benar baru diatur di sini.
  if exists (select 1 from services where id = new.id) then
    return new;
  end if;

  -- Hanya tiket Express dan klaim garansi lahir sudah Disetujui. Klien tidak bisa menyetujui tiket
  -- Biasa sebelum tiketnya ada. RPC definer (impor, pulihkan) membawa keputusannya sendiri.
  if new.is_express or new.warranty_claim_of is not null then
    new.estimate_decision := 'disetujui';
  elsif current_user = 'authenticated' then
    new.estimate_decision := null;
  end if;

  if new.estimate_decision is null then
    new.estimate_decided_at := null;
    new.estimate_decided_by := null;
    new.estimate_decided_by_name := '';
  elsif current_user = 'authenticated' or new.estimate_decided_at is null then
    select m.id, m.name into v_id, v_name
      from memberships m
     where m.user_id = auth.uid() and m.org_id = new.org_id and m.active and m.deleted_at is null
     limit 1;
    new.estimate_decided_at := now();
    new.estimate_decided_by := v_id;
    new.estimate_decided_by_name := coalesce(v_name, '');
  end if;

  -- Tiket baru dari klien mulai di Diterima; hanya Express boleh langsung Pengerjaan.
  if current_user = 'authenticated'
     and not (new.status = 'diterima' or (new.is_express and new.status = 'pengerjaan')) then
    raise exception 'Tiket baru harus dimulai dari tahap Diterima (Express: Pengerjaan).';
  end if;
  return new;
end;
$$;

-- ---------- A. penanda link terkirim (0113) ----------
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
    -- Tiket baru dari klien selalu mulai kosong. Upsert baris lama dan RPC definer (pulihkan)
    -- tidak disentuh: jalur UPDATE di bawah menjaga baris lama.
    if current_user = 'authenticated' and not exists (select 1 from services where id = new.id) then
      new.link_sent_at := null;
    end if;
    return new;
  end if;
  if old.link_sent_at is not null then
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

-- ---------- B. tiket baru dari klien: tanpa uang dan tanda yang punya jalurnya sendiri ----------
create or replace function services_guard_new_row()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user <> 'authenticated' or exists (select 1 from services where id = new.id) then
    return new;
  end if;
  -- Diskon hanya saat Selesai (0110), DP hanya lewat record_down_payment, tanda ambil hanya lewat
  -- UPDATE yang dijaga 0111, dan tanggal Selesai hanya dari riwayat (0080).
  new.discount := 0;
  new.discount_by := null;
  new.discount_by_name := '';
  new.discount_at := null;
  new.down_payment := 0;
  new.picked_up := false;
  new.picked_up_at := null;
  new.completed_at := null;
  return new;
end;
$$;

drop trigger if exists services_guard_new_row on services;
create trigger services_guard_new_row
  before insert on services
  for each row execute function services_guard_new_row();

-- ---------- C. mundur dari Selesai: garansi dan tanggal Selesai dihapus di server ----------
create or replace function services_validate_step_back()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Berawalan services_validate_: jalan SESUDAH services_history_append_only (urutan abjad), jadi
  -- completed_at yang dikosongkan di sini tidak diisi ulang pada pembaruan yang sama.
  if old.status = 'selesai' and service_is_step_back(old.status::text, new.status::text) then
    new.warranty_service_until := null;
    new.warranty_parts_until := null;
    new.spareparts := coalesce((
      select jsonb_agg((t.e - 'warrantyDays' - 'warrantyUntil') order by t.i)
        from jsonb_array_elements(
          case when jsonb_typeof(new.spareparts) = 'array' then new.spareparts else '[]'::jsonb end
        ) with ordinality as t(e, i)
    ), '[]'::jsonb);
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists services_validate_step_back on services;
create trigger services_validate_step_back
  before update on services
  for each row execute function services_validate_step_back();

-- Riwayat tetap hanya bertambah (0058, 0080). completed_at kini diisi hanya saat tiket Selesai atau
-- Lunas, dari entri Selesai TERAKHIR: tiket yang dimundurkan lalu diselesaikan ulang tercatat pada
-- penyelesaian terakhir, dan entri lain (mis. catatan kirim WA) tidak mengisinya kembali.
create or replace function services_history_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.history := old.history || coalesce((
    select jsonb_agg(t.e order by t.i)
    from jsonb_array_elements(coalesce(new.history, '[]'::jsonb)) with ordinality as t(e, i)
    where not exists (
      select 1 from jsonb_array_elements(old.history) as o(entry) where o.entry = t.e
    )
  ), '[]'::jsonb);

  if new.status in ('selesai', 'lunas') then
    new.completed_at := coalesce(new.completed_at, (
      select (t.e->>'at')::timestamptz
      from jsonb_array_elements(coalesce(new.history, '[]'::jsonb)) with ordinality as t(e, i)
      where t.e->>'status' = 'selesai'
        and t.e->>'at' ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
      order by t.i desc
      limit 1
    ));
  end if;

  return new;
end;
$$;

-- ---------- D. ringkasan servis: papan teknisi menurut tanggal Diambil, rupiah hanya Admin/Pemilik ----------
create or replace function service_summary(
  p_org_id uuid,
  p_outlet_id uuid,
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with scoped as (
    -- Sama dengan daftar di aplikasi: cabang aktif + baris tanpa cabang.
    select * from services
    where org_id = p_org_id
      and deleted_at is null
      and (p_outlet_id is null or outlet_id = p_outlet_id or outlet_id is null)
  ),
  taken as (
    -- Tiket yang DIAMBIL dalam rentang (L-80, P30.1): himpunan yang sama dengan Performa Teknisi di
    -- Laporan dan category_profit. Tanggal Diambil = picked_up_at, selain itu entri riwayat penanda
    -- ambil terakhir, selain itu updated_at.
    select
      coalesce(s.technician_id::text, s.technician_name) as tech_key,
      s.technician_name,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as net,
      coalesce(
        s.picked_up_at,
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'edit' and h->>'note' = 'Barang diambil pelanggan'),
        s.updated_at
      ) as taken_at
    from scoped s
    where s.status in ('selesai', 'lunas')
      and s.picked_up
      and s.warranty_claim_of is null
      and coalesce(s.technician_name, '') <> ''
      and (s.picked_up_at >= p_from or (s.picked_up_at is null and s.updated_at >= p_from))
  ),
  board as (
    select
      tech_key,
      (array_agg(technician_name order by taken_at desc))[1] as name,
      count(*) as completed,
      coalesce(sum(net), 0) as revenue
    from taken
    where taken_at >= p_from and taken_at < p_to
    group by tech_key
    order by completed desc, revenue desc
    limit 5
  )
  select jsonb_build_object(
    'total', count(*),
    'unfinished', count(*) filter (where status not in ('selesai', 'lunas', 'batal')),
    'in_process', count(*) filter (where status not in ('selesai', 'lunas', 'batal', 'diterima')),
    'confirmation', count(*) filter (where status = 'konfirmasi'),
    'awaiting_pickup', count(*) filter (
      where not coalesce(picked_up, false) and status in ('selesai', 'lunas')
    ),
    'cancelled_unreturned', count(*) filter (
      where not coalesce(picked_up, false) and status = 'batal'
    ),
    'done', count(*) filter (where status in ('selesai', 'lunas')),
    -- Rupiah hanya untuk Admin dan Pemilik (P31.1); Teknisi menerima 0.
    'lunas_value', case when is_org_manager(p_org_id)
      then coalesce(sum(coalesce(final_cost, 0) - coalesce(discount, 0)) filter (where status = 'lunas'), 0)
      else 0 end,
    'units_in', count(*) filter (where created_at >= p_from and created_at < p_to),
    'leaderboard', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'key', tech_key, 'name', name, 'completed', completed,
            'revenue', case when is_org_manager(p_org_id) then revenue else 0 end
          )
          order by completed desc, revenue desc
        ),
        '[]'::jsonb
      )
      from board
    )
  )
  from scoped
  where not coalesce(archived, false);
$$;

grant execute on function service_summary(uuid, uuid, timestamptz, timestamptz) to authenticated;

-- ---------- E. laba dan modal hanya Pemilik ----------
-- Isi kueri sama persis dengan 0116; yang baru hanya penjaga peran di depannya.
create or replace function category_profit(
  p_org_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_outlet_id uuid default null
) returns table (
  category text,
  units bigint,
  revenue numeric,
  profit numeric
)
language plpgsql stable security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not is_org_owner(p_org_id) then
    raise exception 'Laba per kategori hanya untuk Pemilik.' using errcode = '42501';
  end if;
  return query
  with done as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost,
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
      ), 0) as cost,
      coalesce(
        s.picked_up_at,
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'edit' and h->>'note' = 'Barang diambil pelanggan'),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status in ('selesai', 'lunas')
      and s.picked_up
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      and (s.picked_up_at >= p_from or (s.picked_up_at is null and s.updated_at >= p_from))
  ),
  cancelled as (
    select
      coalesce(nullif(trim(s.category), ''), 'Lainnya') as category,
      greatest(0, coalesce(s.down_payment, 0) - coalesce((
        select sum(e.amount) from expenses e
         where e.org_id = s.org_id and e.deleted_at is null
           and e.description = 'Refund DP servis ' || s.service_no
      ), 0)) as kept,
      coalesce((
        select sum(coalesce((sp->>'qty')::numeric, 0) * coalesce((sp->>'costPrice')::numeric, 0))
        from jsonb_array_elements(
          case when jsonb_typeof(s.spareparts) = 'array' then s.spareparts else '[]'::jsonb end
        ) sp
        where sp->>'kind' = 'manual' or coalesce((sp->>'deducted')::boolean, false)
      ), 0) as cost,
      coalesce(
        (select max((h->>'at')::timestamptz)
           from jsonb_array_elements(
             case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
           ) h
          where h->>'status' = 'batal'),
        s.updated_at
      ) as done_at
    from services s
    where s.org_id = p_org_id
      and s.deleted_at is null
      and s.status = 'batal'
      and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
      and s.updated_at >= p_from
  ),
  ticket_rows as (
    select d.category, 1 as unit, d.final_cost as revenue, d.final_cost - d.cost as profit
      from done d where d.done_at >= p_from and d.done_at < p_to
    union all
    select c.category, 0, c.kept, c.kept - c.cost
      from cancelled c
     where c.done_at >= p_from and c.done_at < p_to and (c.kept > 0 or c.cost > 0)
  )
  select r.category, sum(r.unit)::bigint, sum(r.revenue), sum(r.profit)
  from ticket_rows r
  group by r.category
  order by 4 desc;
end;
$$;

revoke all on function category_profit(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function category_profit(uuid, timestamptz, timestamptz, uuid) to authenticated;

-- Piutang per tiket (0110): Admin dan Pemilik. Isi kueri sama dengan 0110.
create or replace function service_receivables(
  p_org_id uuid,
  p_outlet_id uuid default null
) returns table (
  service_id uuid,
  service_no text,
  customer_name text,
  outstanding numeric,
  since date
)
language plpgsql stable security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not is_org_manager(p_org_id) then
    raise exception 'Hanya Admin atau Pemilik.' using errcode = '42501';
  end if;
  return query
  select
    s.id,
    s.service_no,
    coalesce(s.customer_name, ''),
    coalesce(s.final_cost, 0) - coalesce(s.discount, 0) - coalesce(s.down_payment, 0),
    (coalesce(
      (select min((h->>'at')::timestamptz)
         from jsonb_array_elements(
           case when jsonb_typeof(s.history) = 'array' then s.history else '[]'::jsonb end
         ) h
        where h->>'status' = 'selesai'),
      s.created_at
    ) at time zone 'Asia/Jakarta')::date
  from services s
  where s.org_id = p_org_id
    and s.deleted_at is null
    and s.status = 'selesai'
    and coalesce(s.final_cost, 0) - coalesce(s.discount, 0) - coalesce(s.down_payment, 0) > 0
    and (p_outlet_id is null or s.outlet_id = p_outlet_id or s.outlet_id is null)
  order by 5 asc;
end;
$$;

revoke all on function service_receivables(uuid, uuid) from public, anon;
grant execute on function service_receivables(uuid, uuid) to authenticated;

-- Belanja per pelanggan (0110): Admin dan Pemilik (Teknisi tak membuka menu Pelanggan, 0106).
create or replace function customer_service_stats(p_org_id uuid)
returns table (customer_id uuid, services bigint, paid_total numeric, categories text[])
language plpgsql stable security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not is_org_manager(p_org_id) then
    raise exception 'Hanya Admin atau Pemilik.' using errcode = '42501';
  end if;
  return query
  select s.customer_id,
         count(*) filter (where s.status <> 'batal'),
         coalesce(sum(coalesce(s.final_cost, 0) - coalesce(s.discount, 0)) filter (where s.status = 'lunas'), 0),
         array_remove(array_agg(distinct nullif(trim(s.category), '')), null)
  from services s
  where s.org_id = p_org_id and s.deleted_at is null and s.customer_id is not null
  group by s.customer_id;
end;
$$;

revoke all on function customer_service_stats(uuid) from public, anon;
grant execute on function customer_service_stats(uuid) to authenticated;

-- ---------- F. permukaan publik ----------
-- Alamat nomor urut (`/track?org=&no=`) tidak dipakai lagi (P31.2): hanya kode acak.
revoke all on function track_service(uuid, text) from public, anon, authenticated;
-- fm_log dipanggil trigger dan RPC definer saja; klien tak pernah memanggilnya.
revoke all on function fm_log(uuid, text, text, text, text, jsonb, uuid) from public, anon, authenticated;

-- ---------- G. absensi: tulis langsung oleh staf memakai jam server ----------
-- Sama dengan 0115, ditambah blok "staf menulis langsung" di depan perhitungan.
create or replace function attendance_enforce()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_min numeric;
  v_rpc boolean := coalesce(current_setting('nuara.clock_rpc', true), '') = 'on';
  v_direct boolean;
  v_now text := to_char(fm_local_now(), 'HH24:MI');
begin
  if new.date > fm_local_now()::date then
    raise exception 'Tanggal absensi tidak boleh melewati hari ini';
  end if;

  -- Staf (bukan Pemilik) yang menulis langsung lewat REST, bukan lewat clock_in/clock_out: tanggal harus
  -- hari ini dan jam diambil dari server (PRD F-10.1). Bukti lokasi tak terverifikasi (0115, F).
  v_direct := auth.uid() is not null and not v_rpc and not is_org_owner(new.org_id);
  if v_direct then
    if tg_op = 'INSERT' then
      if new.date <> fm_local_now()::date then
        raise exception 'Absen hanya untuk hari ini.';
      end if;
      if new.status = 'hadir' then
        new.check_in := v_now;
      end if;
      new.check_out := null;
    elsif new.check_out is distinct from old.check_out and new.check_out is not null and old.check_out is null then
      new.check_out := v_now;
    end if;
  end if;

  -- Izin/sakit/alpha bukan shift: jam, terlambat, dan bukti lokasi dibersihkan.
  if new.status <> 'hadir' then
    new.check_in := null;
    new.check_out := null;
    new.late_minutes := 0;
    new.location_unverified := false;
    new.check_in_distance_m := null;
    new.check_out_distance_m := null;
  end if;

  -- Terlambat selalu dari database.
  new.late_minutes := case
    when new.status = 'hadir' then attendance_late_minutes(new.org_id, new.employee_id, new.date, new.check_in)
    else 0
  end;

  -- total_hours dihitung DATABASE, bukan dikirim klien.
  if new.check_in is null or new.check_out is null then
    new.total_hours := 0;
  else
    begin
      v_min := extract(epoch from (new.check_out::time - new.check_in::time)) / 60;
      if v_min < 0 then v_min := v_min + 1440; end if;
      new.total_hours := round((v_min / 60)::numeric, 2);
    exception when others then
      new.total_hours := 0;
    end;
  end if;

  -- Bukti lokasi hanya dari RPC absen. Staf yang menulis langsung tak bisa mengaku terverifikasi.
  if v_direct then
    if tg_op = 'INSERT' then
      new.location_unverified := true;
      new.check_in_distance_m := null;
      new.check_out_distance_m := null;
    else
      new.location_unverified := old.location_unverified or new.check_out is distinct from old.check_out;
      new.check_in_distance_m := old.check_in_distance_m;
      new.check_out_distance_m := old.check_out_distance_m;
    end if;
  end if;

  -- Selain pemilik, hanya boleh MENUTUP shift sendiri.
  if tg_op = 'UPDATE' and not is_org_owner(new.org_id) then
    if new.check_in    is distinct from old.check_in
       or new.date        is distinct from old.date
       or new.status      is distinct from old.status
       or new.employee_id is distinct from old.employee_id
       or new.outlet_id   is distinct from old.outlet_id then
      raise exception 'Hanya pemilik yang boleh mengubah absensi';
    end if;
    if old.check_out is not null and new.check_out is distinct from old.check_out then
      raise exception 'Jam keluar sudah tercatat';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

comment on function attendance_enforce is
  'Menghitung ulang total_hours dan late_minutes, menolak tanggal masa depan, mengosongkan jam dan bukti pada baris non-hadir, memakai jam server dan tanggal hari ini untuk tulis langsung oleh staf, memastikan bukti lokasi hanya lahir dari clock_in/clock_out, dan membatasi non-pemilik hanya menutup shift sendiri.';

-- ---------- H. uang: saldo dan catatan uang hanya lewat transaksi ----------
create or replace function wallets_guard_balance()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- RPC definer (transaksi uang, pulihkan), service_role, dan migrasi tidak dibatasi.
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Upsert akun lama jatuh ke jalur UPDATE di bawah.
    if not exists (select 1 from wallets where id = new.id) and coalesce(new.balance, 0) < 0 then
      raise exception 'Saldo awal akun tidak boleh minus.';
    end if;
    return new;
  end if;
  if new.balance is distinct from old.balance then
    raise exception 'Saldo akun hanya berubah lewat transaksi di menu Keuangan.';
  end if;
  return new;
end;
$$;

drop trigger if exists wallets_guard_balance on wallets;
create trigger wallets_guard_balance
  before insert or update on wallets
  for each row execute function wallets_guard_balance();

create or replace function money_rows_rpc_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user = 'authenticated' then
    raise exception 'Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists incomes_rpc_only on incomes;
create trigger incomes_rpc_only
  before insert or update or delete on incomes
  for each row execute function money_rows_rpc_only();

drop trigger if exists expenses_rpc_only on expenses;
create trigger expenses_rpc_only
  before insert or update or delete on expenses
  for each row execute function money_rows_rpc_only();

-- ---------- I. uang integer rupiah ----------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('services', 'estimate_cost'), ('services', 'final_cost'), ('services', 'down_payment'),
      ('services', 'discount'), ('incomes', 'amount'), ('expenses', 'amount'), ('wallets', 'balance')
    ) as v(tbl, col)
  loop
    if not exists (
      select 1 from pg_constraint where conname = c.tbl || '_' || c.col || '_rupiah'
    ) then
      execute format(
        'alter table %I add constraint %I check (%I is null or %I = trunc(%I)) not valid',
        c.tbl, c.tbl || '_' || c.col || '_rupiah', c.col, c.col, c.col
      );
    end if;
  end loop;
end $$;

-- ---------- J. cari tiket dari nomor WA ----------
-- Bentuk nomor diseragamkan ke awalan 0 (628xx = 08xx), lalu dicari sebagai potongan berurutan.
-- Security invoker: RLS service_contacts (0106) membuat Teknisi selalu mendapat hasil kosong.
create or replace function service_ids_by_phone(p_org_id uuid, p_query text)
returns setof uuid
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with q as (
    select case when d like '62%' then '0' || substr(d, 3) else d end as d
      from (select regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g') as d) x
  )
  select c.service_id
    from service_contacts c, q
   where c.org_id = p_org_id
     and length(q.d) >= 3
     and position(q.d in (
       select case when p like '62%' then '0' || substr(p, 3) else p end
         from (select regexp_replace(c.phone, '[^0-9]', '', 'g') as p) y
     )) > 0
   limit 200;
$$;

revoke all on function service_ids_by_phone(uuid, text) from public, anon;
grant execute on function service_ids_by_phone(uuid, text) to authenticated;

-- ---------- K. pulihkan cadangan: kode lacak ikut dipulihkan ----------
-- Sama dengan 0086, ditambah sisipan service_tracking sesudah services. Trigger INSERT tiket (A dan B di
-- atas) tidak lagi mengubah baris yang dipulihkan RPC ini: keputusan estimasi, stempel, link terkirim,
-- diskon, DP, dan tanda ambil kembali seperti di cadangan; nomor WA dipindah ke service_contacts oleh
-- services_move_phone (0106).
create or replace function restore_org_data(p_org_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total int := 0;
  v_n int;
begin
  if not is_org_owner(p_org_id) then
    raise exception 'Forbidden: hanya owner yang boleh memulihkan data';
  end if;

  -- 0086: transfer lebih dulu — FK RESTRICT ke wallets.
  delete from wallet_transfers where org_id = p_org_id;
  delete from task_instances  where org_id = p_org_id;
  delete from task_templates  where org_id = p_org_id;
  delete from attendance      where org_id = p_org_id;
  delete from incomes         where org_id = p_org_id;
  delete from expenses        where org_id = p_org_id;
  delete from sales           where org_id = p_org_id;
  delete from purchase_orders where org_id = p_org_id;
  delete from services        where org_id = p_org_id;
  delete from inventory_items where org_id = p_org_id;
  delete from fixed_costs     where org_id = p_org_id;
  delete from wallets         where org_id = p_org_id;
  delete from customers       where org_id = p_org_id;
  delete from suppliers       where org_id = p_org_id;
  delete from outlets         where org_id = p_org_id;
  -- activity_logs / memberships / organizations / invoices SENGAJA tidak disentuh.

  insert into outlets
  select (jsonb_populate_record(null::outlets,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'outlets','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into suppliers
  select (jsonb_populate_record(null::suppliers,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'suppliers','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into customers
  select (jsonb_populate_record(null::customers,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'customers','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into wallets
  select (jsonb_populate_record(null::wallets,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'wallets','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 0086: sesudah wallets (FK). Backup lama tanpa kunci ini = tanpa transfer.
  insert into wallet_transfers
  select (jsonb_populate_record(null::wallet_transfers,
    e || jsonb_build_object('org_id', p_org_id, 'created_by', null))).*
  from jsonb_array_elements(coalesce(p_payload->'wallet_transfers','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into inventory_items
  select (jsonb_populate_record(null::inventory_items,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'inventory_items','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into fixed_costs
  select (jsonb_populate_record(null::fixed_costs,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'fixed_costs','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into services
  select (jsonb_populate_record(null::services,
    e || jsonb_build_object('org_id', p_org_id, 'technician_id', null))).*
  from jsonb_array_elements(coalesce(p_payload->'services','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 0118: kode lacak tiket (tabel tanpa FK ke services, 0100). Pemulihan di database yang sama
  -- mempertahankan kode yang ada; cadangan otomatis membawa kodenya untuk pemulihan ke database baru,
  -- supaya QR di nota yang sudah dicetak tetap terbuka.
  insert into service_tracking (service_id, org_id, track_code, print_count, last_printed_at, last_printed_kind, created_at)
  select x.service_id, p_org_id, x.track_code, greatest(coalesce(x.print_count, 0), 0), x.last_printed_at,
         x.last_printed_kind, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::service_tracking, coalesce(p_payload->'service_tracking', '[]'::jsonb)) x
   where x.track_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'
     and exists (select 1 from services s where s.id = x.service_id and s.org_id = p_org_id)
  on conflict do nothing;

  insert into purchase_orders
  select (jsonb_populate_record(null::purchase_orders,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'purchase_orders','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into sales
  select (jsonb_populate_record(null::sales,
    e || jsonb_build_object('org_id', p_org_id, 'cashier_id', null))).*
  from jsonb_array_elements(coalesce(p_payload->'sales','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into incomes
  select (jsonb_populate_record(null::incomes,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'incomes','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into expenses
  select (jsonb_populate_record(null::expenses,
    e || jsonb_build_object('org_id', p_org_id))).*
  from jsonb_array_elements(coalesce(p_payload->'expenses','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into attendance
  select (jsonb_populate_record(null::attendance,
    e || jsonb_build_object('org_id', p_org_id, 'employee_id', null))).*
  from jsonb_array_elements(coalesce(p_payload->'attendance','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into task_templates
  select (jsonb_populate_record(null::task_templates,
    e || jsonb_build_object('org_id', p_org_id, 'assignee_employee_id', null))).*
  from jsonb_array_elements(coalesce(p_payload->'task_templates','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into task_instances
  select (jsonb_populate_record(null::task_instances,
    e || jsonb_build_object('org_id', p_org_id, 'completed_by_id', null))).*
  from jsonb_array_elements(coalesce(p_payload->'task_instances','[]'::jsonb)) e;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  perform fm_log(p_org_id, 'data.restore', 'organization', p_org_id::text,
                 v_total || ' data dipulihkan dari backup',
                 jsonb_build_object('restored', v_total));

  return jsonb_build_object('ok', true, 'restored', v_total);
end;
$$;

-- ---------- L. nomor WA pelanggan tidak tersimpan di Log Aktivitas ----------
-- Klien lama menulis `meta.phone` pada catatan Tambah/Ubah pelanggan (CLAUDE.md butir 10). Klien baru hanya
-- menulis `phoneChanged`; catatan lama dibersihkan di sini. Idempoten.
update activity_logs
   set meta = meta - 'phone'
 where action in ('customer.create', 'customer.update')
   and meta ? 'phone';
