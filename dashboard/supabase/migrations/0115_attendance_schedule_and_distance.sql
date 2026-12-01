-- 0115 (Nuara L-79): absensi. Jadwal kerja dan terlambat, lokasi tidak terverifikasi, hanya jarak yang disimpan.
--
-- Keputusan Pemilik P18.7 dan P29 (PRD F-10, F-08.2, AFD F-10, IPD G-10 dan G-30):
--
--   A. Radius absen TETAP 100 m (tidak lagi `outlets.geofence_radius_m`; kolomnya dibiarkan, tak dibaca).
--      Di luar radius ditolak untuk masuk dan pulang: "Posisi <jarak> m dari workshop. Absen hanya bisa
--      dalam radius 100 m."
--   B. Izin lokasi ditolak, GPS tak terbaca, atau titik workshop belum diisi: absen TETAP tersimpan dan
--      diberi tanda `location_unverified`. Dulu outlet berpagar menolak absen tanpa lokasi.
--   C. Hanya jarak yang disimpan (`check_in_distance_m`, `check_out_distance_m`), bukan koordinat. Kolom
--      `check_in_lat`, `check_in_lng`, `check_out_lat`, `check_out_lng` (0076) DIHAPUS. Koordinat yang sudah
--      tersimpan dikonversi dulu menjadi jarak (bila titik workshop ada), lalu dibuang; tidak bisa dikembalikan.
--   D. Terlambat: `late_minutes` (0 = tepat waktu, tanpa jadwal, atau hari libur) dihitung TRIGGER dari jam
--      masuk, tanggal, dan jadwal staf, jadi tak bisa dipalsukan klien dan ikut dihitung ulang saat Pemilik
--      mengoreksi jam masuk. Jumlah menit dihitung dari jam masuk jadwal; baru terhitung bila melewati
--      jadwal + toleransi (jadwal 09.00, toleransi 10: 09.10 tepat waktu, 09.20 terlambat 20 menit).
--   E. Jadwal kerja disimpan di `organizations.settings.workSchedules`, kunci id keanggotaan lalu nomor hari
--      ISO (1 Senin sampai 7 Minggu), isi `{"in":"09:00","out":"17:00"}`; hari tanpa kunci = libur. Toleransi
--      dari `settings.lateToleranceMinutes` (L-70). Hanya Pemilik yang menulis pengaturan toko, jadi tak ada
--      tabel atau penjaga baru.
--   F. Bukti lokasi hanya lahir dari RPC `clock_in` dan `clock_out` (menyalakan penanda transaksi
--      `nuara.clock_rpc`). Penulisan langsung oleh staf lewat REST selalu bertanda tidak terverifikasi tanpa
--      jarak, dan staf tak bisa mengubah bukti itu lagi. Pemilik (absen manual dan koreksi) tak dibatasi.
--
-- Idempoten.

-- ---------- kolom baru ----------
alter table attendance add column if not exists late_minutes integer not null default 0 check (late_minutes >= 0);
alter table attendance add column if not exists location_unverified boolean not null default false;
alter table attendance add column if not exists check_in_distance_m integer check (check_in_distance_m >= 0);
alter table attendance add column if not exists check_out_distance_m integer check (check_out_distance_m >= 0);

-- ---------- pembantu ----------
-- Jarak lingkaran besar dalam meter, dibulatkan.
create or replace function attendance_distance_m(
  p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision
) returns integer
language sql immutable
as $$
  select round(6371000 * 2 * asin(sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2) +
    cos(radians(p_lat1)) * cos(radians(p_lat2)) *
    power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  )))::integer
$$;

-- Titik workshop untuk sebuah absen: outlet yang disebut bila punya titik, selain itu outlet utama, selain itu
-- outlet mana pun yang punya titik (cara yang sama dengan tombol Rute di halaman lacak, L-77).
create or replace function attendance_point(p_org_id uuid, p_outlet_id uuid)
returns table (lat double precision, lng double precision)
language sql stable
set search_path = public, pg_temp
as $$
  select o.lat, o.lng
    from outlets o
   where o.org_id = p_org_id and o.deleted_at is null
     and o.lat is not null and o.lng is not null
   order by (o.id = p_outlet_id) desc, coalesce(o.is_primary, false) desc, o.created_at
   limit 1
$$;

-- Menit terlambat dari jadwal (lihat D dan E di atas).
create or replace function attendance_late_minutes(
  p_org_id uuid, p_employee_id uuid, p_date date, p_check_in text
) returns integer
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_time_re constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  v_settings jsonb;
  v_slot jsonb;
  v_start text;
  v_tol integer := 0;
  v_delay integer;
begin
  if p_check_in is null or p_check_in !~ v_time_re or p_employee_id is null or p_date is null then
    return 0;
  end if;
  select settings into v_settings from organizations where id = p_org_id;
  v_slot := v_settings -> 'workSchedules' -> p_employee_id::text -> (extract(isodow from p_date)::integer)::text;
  if v_slot is null or jsonb_typeof(v_slot) <> 'object' then
    return 0; -- tanpa jadwal atau hari libur: tidak pernah terlambat
  end if;
  v_start := v_slot ->> 'in';
  if v_start is null or v_start !~ v_time_re then
    return 0;
  end if;
  if (v_settings ->> 'lateToleranceMinutes') ~ '^[0-9]{1,3}$' then
    v_tol := least(120, (v_settings ->> 'lateToleranceMinutes')::integer);
  end if;
  v_delay := (substr(p_check_in, 1, 2)::integer * 60 + substr(p_check_in, 4, 2)::integer)
           - (substr(v_start, 1, 2)::integer * 60 + substr(v_start, 4, 2)::integer);
  return case when v_delay > v_tol then v_delay else 0 end;
end;
$$;
revoke all on function attendance_late_minutes(uuid, uuid, date, text) from public, anon, authenticated;
revoke all on function attendance_point(uuid, uuid) from public, anon, authenticated;

-- ---------- koordinat lama: jadi jarak, lalu dibuang ----------
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'attendance' and column_name = 'check_in_lat'
  ) then
    update attendance a
       set check_in_distance_m = (
         select attendance_distance_m(p.lat, p.lng, a.check_in_lat, a.check_in_lng)
           from attendance_point(a.org_id, a.outlet_id) p)
     where a.check_in_lat is not null and a.check_in_lng is not null;
    update attendance a
       set check_out_distance_m = (
         select attendance_distance_m(p.lat, p.lng, a.check_out_lat, a.check_out_lng)
           from attendance_point(a.org_id, a.outlet_id) p)
     where a.check_out_lat is not null and a.check_out_lng is not null;
    alter table attendance
      drop column check_in_lat,
      drop column check_in_lng,
      drop column check_out_lat,
      drop column check_out_lng;
  end if;
end $$;

-- ---------- penjaga baris absensi ----------
-- Sama dengan 0076, ditambah D dan F.
create or replace function attendance_enforce()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_min numeric;
  v_rpc boolean := coalesce(current_setting('nuara.clock_rpc', true), '') = 'on';
begin
  if new.date > fm_local_now()::date then
    raise exception 'Tanggal absensi tidak boleh melewati hari ini';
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

  -- Terlambat selalu dari database (D).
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

  -- Bukti lokasi hanya dari RPC absen (F). Staf yang menulis langsung tak bisa mengaku terverifikasi.
  if auth.uid() is not null and not v_rpc and not is_org_owner(new.org_id) then
    if tg_op = 'INSERT' then
      new.location_unverified := true;
      new.check_in_distance_m := null;
      new.check_out_distance_m := null;
    else
      new.location_unverified := old.location_unverified;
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
  'Menghitung ulang total_hours dan late_minutes, menolak tanggal masa depan, mengosongkan jam dan bukti pada baris non-hadir, memastikan bukti lokasi hanya lahir dari clock_in/clock_out, dan membatasi non-pemilik hanya menutup shift sendiri.';

-- ---------- clock_in ----------
create or replace function clock_in(
  p_org_id uuid,
  p_outlet_id uuid,
  p_employee_id uuid,
  p_lat double precision default null,
  p_lng double precision default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_radius_m constant integer := 100;
  v_outlet outlets%rowtype;
  v_pt record;
  v_dist integer;
  v_unverified boolean := true;
  v_att_id uuid;
  v_emp memberships%rowtype;
  v_today date := fm_local_now()::date;
  v_existing text;
  v_exists boolean;
begin
  if not is_org_member(p_org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(p_org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not (is_self_membership(p_employee_id, p_org_id) or is_org_owner(p_org_id)) then
    raise exception 'Hanya bisa absen untuk diri sendiri';
  end if;

  select * into v_emp from memberships where id = p_employee_id and org_id = p_org_id;
  if not found then raise exception 'Employee not found'; end if;

  select * into v_outlet from outlets where id = p_outlet_id and org_id = p_org_id;
  if not found then raise exception 'Outlet not found'; end if;

  select a.check_in, true into v_existing, v_exists
    from attendance a
   where a.org_id = p_org_id and a.employee_id = p_employee_id
     and a.date = v_today and a.deleted_at is null
   limit 1;
  if coalesce(v_exists, false) then
    if v_existing is not null then
      raise exception 'Sudah absen masuk pukul %.', v_existing;
    end if;
    raise exception 'Sudah tercatat absen hari ini';
  end if;

  -- Lokasi: terverifikasi hanya bila titik workshop ada DAN lokasi terbaca; selain itu tetap tersimpan
  -- dengan tanda. Di luar radius ditolak.
  select * into v_pt from attendance_point(p_org_id, p_outlet_id);
  if v_pt.lat is not null and p_lat is not null and p_lng is not null
     and abs(p_lat) <= 90 and abs(p_lng) <= 180 then
    v_dist := attendance_distance_m(v_pt.lat, v_pt.lng, p_lat, p_lng);
    if v_dist > c_radius_m then
      raise exception 'Posisi % m dari workshop. Absen hanya bisa dalam radius % m.', v_dist, c_radius_m;
    end if;
    v_unverified := false;
  end if;

  perform set_config('nuara.clock_rpc', 'on', true);
  insert into attendance (org_id, outlet_id, employee_id, employee_name, date, status,
                          check_in, note, location_unverified, check_in_distance_m)
  values (p_org_id, p_outlet_id, p_employee_id, v_emp.name, v_today, 'hadir',
          to_char(fm_local_now(), 'HH24:MI'), '', v_unverified, v_dist)
  returning id into v_att_id;
  perform set_config('nuara.clock_rpc', 'off', true);

  return v_att_id;
end;
$$;

-- ---------- clock_out ----------
create or replace function clock_out(
  p_attendance_id uuid,
  p_lat double precision default null,
  p_lng double precision default null
) returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_radius_m constant integer := 100;
  v_att attendance%rowtype;
  v_pt record;
  v_dist integer;
  v_unverified boolean := true;
  v_hours numeric;
  v_out text := to_char(fm_local_now(), 'HH24:MI');
begin
  select * into v_att from attendance where id = p_attendance_id;
  if not found then raise exception 'Absensi tidak ditemukan'; end if;

  if not is_org_member(v_att.org_id) then raise exception 'Forbidden'; end if;
  if not is_org_active(v_att.org_id) then raise exception 'Langganan tidak aktif'; end if;
  if not (is_self_membership(v_att.employee_id, v_att.org_id) or is_org_owner(v_att.org_id)) then
    raise exception 'Hanya bisa absen untuk diri sendiri';
  end if;

  if v_att.check_in is null then raise exception 'Belum ada jam masuk'; end if;
  if v_att.check_out is not null then raise exception 'Jam keluar sudah tercatat'; end if;

  select * into v_pt from attendance_point(v_att.org_id, v_att.outlet_id);
  if v_pt.lat is not null and p_lat is not null and p_lng is not null
     and abs(p_lat) <= 90 and abs(p_lng) <= 180 then
    v_dist := attendance_distance_m(v_pt.lat, v_pt.lng, p_lat, p_lng);
    if v_dist > c_radius_m then
      raise exception 'Posisi % m dari workshop. Absen hanya bisa dalam radius % m.', v_dist, c_radius_m;
    end if;
    v_unverified := false;
  end if;

  perform set_config('nuara.clock_rpc', 'on', true);
  update attendance
     set check_out = v_out,
         check_out_distance_m = v_dist,
         location_unverified = location_unverified or v_unverified
   where id = p_attendance_id
  returning total_hours into v_hours;
  perform set_config('nuara.clock_rpc', 'off', true);

  return v_hours;
end;
$$;
