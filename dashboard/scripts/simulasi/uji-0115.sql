-- ============================================================
-- Uji migrasi 0115 (absensi: jadwal, terlambat, lokasi tidak terverifikasi, hanya jarak; L-79) di
-- PostgreSQL 16 lokal. Satu transaksi yang diakhiri ROLLBACK.
--
--   bash scripts/simulasi/jalankan.sh 0115_attendance_schedule_and_distance.sql scripts/simulasi/uji-0115.sql
--
-- Identitas (dari satu-toko.sql): Pemilik 1111, Admin Sari 2222, Teknisi Rizal 3333 (jadwal 09.00,
-- toleransi 10 menit), Dimas 4444 (tanpa jadwal). Jam server diganti jam uji lewat `uji.now` (WIB).
-- Tanggal uji: 7 Des 2026 = Senin ... 13 Des = Minggu. Baris terakhir yang diharapkan:
--   NOTICE:  UJI 0115 LULUS
-- ============================================================

begin;

select o.id::text as uji_org from organizations o limit 1 \gset
select set_config('uji.org', :'uji_org', true);

-- Keadaan SEBELUM migrasi: outlet utama berpagar (radius 200 lama) dan absen lama berkoordinat.
insert into outlets (id, org_id, name, address, is_primary, lat, lng, geofence_radius_m)
values ('d0000000-0000-4000-8000-0000000000a1', current_setting('uji.org')::uuid, 'Workshop', '', true, -6.9175, 107.5321, 200);
select set_config('uji.outlet', 'd0000000-0000-4000-8000-0000000000a1', true);

-- [hanya-saat-migrasi] absen lama berkoordinat: kolomnya dibuang 0115
-- Rizal (5 hari lalu): masuk 22 m dari titik, pulang 44 m dari titik. Dimas: tanpa koordinat.
insert into attendance (id, org_id, outlet_id, employee_id, employee_name, date, status, check_in, check_out, note,
                        check_in_lat, check_in_lng, check_out_lat, check_out_lng)
values ('e0000000-0000-4000-8000-000000000001', current_setting('uji.org')::uuid, 'd0000000-0000-4000-8000-0000000000a1',
        'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', fm_local_now()::date - 5, 'hadir', '08:55', '17:05', 'lama',
        -6.9173, 107.5321, -6.9171, 107.5321),
       ('e0000000-0000-4000-8000-000000000002', current_setting('uji.org')::uuid, null,
        'a0000000-0000-4000-8000-000000000004', 'Dimas Teknisi', fm_local_now()::date - 5, 'hadir', '09:30', '17:00', '', null, null, null, null),
       -- tanpa outlet sendiri: titiknya memakai outlet utama
       ('e0000000-0000-4000-8000-000000000003', current_setting('uji.org')::uuid, null,
        'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', fm_local_now()::date - 6, 'hadir', '09:00', null, '',
        -6.9175, 107.5323, null, null);
-- [/hanya-saat-migrasi]

\i /tmp/0115_attendance_schedule_and_distance.sql

-- ---------- alat uji ----------
create or replace function fm_local_now() returns timestamp language sql stable set search_path = public, pg_temp as $$
  select coalesce(nullif(current_setting('uji.now', true), '')::timestamp, now() at time zone 'Asia/Jakarta') $$;

create function uji_nilai(p_nama text, p_sql text, p_harapan text)
returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  assert v is not distinct from p_harapan, format('%s: harapan [%s], hasil [%s]', p_nama, p_harapan, v);
  raise notice 'ok  %', p_nama;
end $$;

create function uji_coba(p_nama text, p_uid text, p_sql text, p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
declare v_ok boolean := true; v_msg text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  begin
    execute p_sql;
  exception when others then
    v_ok := false;
    v_msg := sqlerrm;
  end;
  assert v_ok = p_ok, format('%s: harapan %s, hasil %s (%s)', p_nama, p_ok, v_ok, v_msg);
  if p_pesan is not null then
    assert v_msg like '%' || p_pesan || '%', format('%s: pesan "%s" tidak memuat "%s"', p_nama, v_msg, p_pesan);
  end if;
  raise notice 'ok  %', p_nama;
end $$;

-- Absen masuk pada jam uji (WIB). lat/lng 'null' = lokasi tak terbaca.
create function uji_masuk(p_nama text, p_uid text, p_emp text, p_waktu text, p_lat text, p_lng text,
                          p_ok boolean, p_pesan text default null)
returns void language plpgsql as $$
begin
  perform set_config('uji.now', p_waktu, true);
  perform uji_coba(p_nama, p_uid,
    format('select clock_in(%L::uuid, %L::uuid, %L::uuid, %s, %s)', current_setting('uji.org'), current_setting('uji.outlet'), p_emp, p_lat, p_lng),
    p_ok, p_pesan);
end $$;

create function uji_baris(p_emp text, p_tanggal text, p_kolom text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %s::text from attendance where employee_id = %L::uuid and date = %L::date and deleted_at is null', p_kolom, p_emp, p_tanggal) into v;
  return v;
end $$;

grant execute on function fm_local_now() to authenticated;
grant execute on function uji_coba(text, text, text, boolean, text) to authenticated;
grant execute on function uji_masuk(text, text, text, text, text, text, boolean, text) to authenticated;
grant execute on function uji_baris(text, text, text) to authenticated;

select m.id::text as uji_pemilik from memberships m where m.role = 'owner' limit 1 \gset
select set_config('uji.pemilik', :'uji_pemilik', true);

-- ---------- koordinat lama jadi jarak, lalu dibuang ----------
select uji_nilai('Kolom koordinat lama tak ada lagi', $q$select count(*)::text from information_schema.columns where table_name = 'attendance' and column_name in ('check_in_lat','check_in_lng','check_out_lat','check_out_lng')$q$, '0');
select uji_nilai('Kolom baru ada', $q$select count(*)::text from information_schema.columns where table_name = 'attendance' and column_name in ('late_minutes','location_unverified','check_in_distance_m','check_out_distance_m')$q$, '4');
-- [hanya-saat-migrasi] konversi koordinat lama saat 0115 dipasang
select uji_nilai('Jarak masuk lama dihitung dari koordinatnya (22 m)', $q$select (check_in_distance_m between 20 and 24)::text from attendance where id = 'e0000000-0000-4000-8000-000000000001'$q$, 'true');
select uji_nilai('Jarak pulang lama dihitung (44 m)', $q$select (check_out_distance_m between 42 and 46)::text from attendance where id = 'e0000000-0000-4000-8000-000000000001'$q$, 'true');
select uji_nilai('Absen lama tanpa outlet memakai titik outlet utama (22 m)', $q$select (check_in_distance_m between 20 and 24)::text from attendance where id = 'e0000000-0000-4000-8000-000000000003'$q$, 'true');
select uji_nilai('Absen lama tanpa koordinat tak mendapat jarak', $q$select (check_in_distance_m is null)::text from attendance where id = 'e0000000-0000-4000-8000-000000000002'$q$, 'true');
select uji_nilai('Jam dan total jam absen lama tak berubah', $q$select check_in || '|' || check_out || '|' || total_hours::text || '|' || note from attendance where id = 'e0000000-0000-4000-8000-000000000001'$q$, '08:55|17:05|8.17|lama');
-- [/hanya-saat-migrasi]
do $$ begin
  begin
    insert into attendance (org_id, employee_id, date, check_in_lat) values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-01', -6.9);
    assert false, 'koordinat masih bisa ditulis';
  exception when undefined_column then raise notice 'ok  koordinat tak bisa lagi ditulis (kolomnya tak ada)'; end;
end $$;

-- ---------- jadwal Rizal: Senin sampai Sabtu 09.00 ; toleransi 10 menit ----------
update organizations set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
  'lateToleranceMinutes', 10,
  'workSchedules', jsonb_build_object('a0000000-0000-4000-8000-000000000003', jsonb_build_object(
     '1', jsonb_build_object('in','09:00','out','17:00'), '2', jsonb_build_object('in','09:00','out','17:00'),
     '3', jsonb_build_object('in','09:00','out','17:00'), '4', jsonb_build_object('in','09:00','out','17:00'),
     '5', jsonb_build_object('in','09:00','out','17:00'), '6', jsonb_build_object('in','09:00','out','17:00'))));

set local role authenticated;

-- Senin 7 Des 09.20, di workshop: terlambat 20 menit, terverifikasi, jarak tersimpan.
select uji_masuk('Rizal Senin 09.20 di workshop', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-07 09:20:00', '-6.9174', '107.5321', true);
-- Selasa 8 Des 09.10: tepat batas toleransi, tidak terlambat.
select uji_masuk('Rizal Selasa 09.10 (batas toleransi)', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-08 09:10:00', '-6.9175', '107.5321', true);
-- Rabu 9 Des 09.11: satu menit lewat batas, terlambat 11 menit.
select uji_masuk('Rizal Rabu 09.11', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-09 09:11:00', '-6.9175', '107.5321', true);
-- Kamis 10 Des 08.50, izin lokasi ditolak: tetap tersimpan dengan tanda.
select uji_masuk('Rizal Kamis GPS ditolak', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-10 08:50:00', 'null', 'null', true);
-- Jumat 11 Des, 600 m dari titik: ditolak, tak ada baris.
select uji_masuk('Rizal Jumat di luar radius ditolak', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-11 09:00:00', '-6.9120', '107.5321', false, 'dari workshop. Absen hanya bisa dalam radius 100 m.');
-- Minggu 13 Des 10.30: libur, tetap hadir, tak terlambat.
select uji_masuk('Rizal Minggu (libur) 10.30', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-13 10:30:00', '-6.9175', '107.5321', true);
-- Dimas tanpa jadwal, Senin 11.00: hadir, tak terlambat.
select uji_masuk('Dimas tanpa jadwal Senin 11.00', '44444444-4444-4444-8444-444444444444', 'a0000000-0000-4000-8000-000000000004', '2026-12-07 11:00:00', '-6.9175', '107.5321', true);
-- Absen dua kali di hari yang sama.
select uji_masuk('Rizal Senin dua kali ditolak dengan jam pertama', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000003', '2026-12-07 09:45:00', '-6.9175', '107.5321', false, 'Sudah absen masuk pukul 09:20.');
-- Absen untuk orang lain.
select uji_masuk('Rizal absen atas nama Dimas ditolak', '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000004', '2026-12-08 09:00:00', '-6.9175', '107.5321', false, 'Hanya bisa absen untuk diri sendiri');
-- Koordinat di luar jangkauan bumi: dianggap tak terbaca.
select uji_masuk('Koordinat mustahil dianggap tak terbaca (tersimpan, tak terverifikasi)', '44444444-4444-4444-8444-444444444444', 'a0000000-0000-4000-8000-000000000004', '2026-12-08 11:05:00', '999', '999', true);

reset role;
select uji_nilai('Senin 09.20: terlambat 20 menit', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'late_minutes')$q$, '20');
select uji_nilai('Senin: terverifikasi dan jarak kecil', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'location_unverified') || '|' || (uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'check_in_distance_m')::int between 8 and 14)::text$q$, 'false|true');
select uji_nilai('Selasa 09.10: tidak terlambat', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-08', 'late_minutes')$q$, '0');
select uji_nilai('Rabu 09.11: terlambat 11 menit', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-09', 'late_minutes')$q$, '11');
select uji_nilai('Kamis GPS ditolak: tersimpan, tak terverifikasi, tanpa jarak, tidak terlambat', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-10', 'location_unverified') || '|' || coalesce(uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-10', 'check_in_distance_m'), 'null') || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-10', 'late_minutes')$q$, 'true|null|0');
select uji_nilai('Jumat di luar radius: tak ada baris', $q$select count(*)::text from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-11'$q$, '0');
select uji_nilai('Minggu libur: hadir, tak terlambat', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-13', 'late_minutes') || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-13', 'status')$q$, '0|hadir');
select uji_nilai('Dimas tanpa jadwal: tak terlambat', $q$select uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-07', 'late_minutes')$q$, '0');
select uji_nilai('Koordinat mustahil: tersimpan tak terverifikasi tanpa jarak', $q$select uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-08', 'location_unverified') || '|' || coalesce(uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-08', 'check_in_distance_m'), 'null')$q$, 'true|null');

-- ---------- absen pulang ----------
set local role authenticated;
select set_config('uji.now', '2026-12-07 17:05:00', true);
select uji_coba('Rizal pulang Senin di workshop', '33333333-3333-4333-8333-333333333333', format('select clock_out(%L::uuid, -6.9176, 107.5321)', (select id from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-07')), true);
select set_config('uji.now', '2026-12-08 17:00:00', true);
select uji_coba('Rizal pulang Selasa tanpa lokasi: tersimpan', '33333333-3333-4333-8333-333333333333', format('select clock_out(%L::uuid)', (select id from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-08')), true);
select set_config('uji.now', '2026-12-09 17:00:00', true);
select uji_coba('Rizal pulang Rabu di luar radius ditolak', '33333333-3333-4333-8333-333333333333', format('select clock_out(%L::uuid, -6.9100, 107.5321)', (select id from attendance where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-09')), false, 'dari workshop. Absen hanya bisa dalam radius 100 m.');
reset role;
select uji_nilai('Pulang Senin: jarak tersimpan, tetap terverifikasi', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'location_unverified') || '|' || (uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'check_out_distance_m')::int between 8 and 20)::text || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'total_hours')$q$, 'false|true|7.75');
select uji_nilai('Pulang Selasa tanpa lokasi: baris jadi tak terverifikasi, jam pulang tersimpan', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-08', 'location_unverified') || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-08', 'check_out')$q$, 'true|17:00');
select uji_nilai('Pulang Rabu ditolak: jam pulang tetap kosong', $q$select coalesce(uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-09', 'check_out'), 'kosong')$q$, 'kosong');

-- ---------- titik workshop belum diisi: absen tetap tersimpan, tak terverifikasi ----------
update outlets set lat = null, lng = null where id = 'd0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select uji_masuk('Titik workshop kosong: tersimpan', '44444444-4444-4444-8444-444444444444', 'a0000000-0000-4000-8000-000000000004', '2026-12-09 10:00:00', '-6.9175', '107.5321', true);
reset role;
select uji_nilai('...bertanda tak terverifikasi tanpa jarak', $q$select uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-09', 'location_unverified') || '|' || coalesce(uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-09', 'check_in_distance_m'), 'null')$q$, 'true|null');
update outlets set lat = -6.9175, lng = 107.5321 where id = 'd0000000-0000-4000-8000-0000000000a1';

-- ---------- bukti tak bisa dipalsukan staf ----------
select set_config('uji.now', '2026-12-14 10:00:00', true);
set local role authenticated;
select uji_coba('Rizal menulis baris sendiri langsung (REST) mengaku terverifikasi 5 m dan tepat waktu', '33333333-3333-4333-8333-333333333333',
  $q$insert into attendance (org_id, employee_id, employee_name, date, status, check_in, location_unverified, check_in_distance_m, late_minutes) values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', 'Rizal Pratama', '2026-12-14', 'hadir', '09:30', false, 5, 0)$q$, true);
select uji_coba('Rizal mengubah bukti lokasi di baris Selasa', '33333333-3333-4333-8333-333333333333',
  $q$update attendance set location_unverified = false, check_in_distance_m = 3, check_out_distance_m = 3 where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-08'$q$, true);
select uji_coba('Rizal menulis jadwal sendiri ke pengaturan toko', '33333333-3333-4333-8333-333333333333',
  $q$update organizations set settings = settings || '{"workSchedules":{}}'::jsonb$q$, true);
reset role;
select uji_nilai('Tulis langsung: tertanda tak terverifikasi, tanpa jarak', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-14', 'location_unverified') || '|' || coalesce(uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-14', 'check_in_distance_m'), 'null')$q$, 'true|null');
-- [hanya-saat-migrasi] sejak 0118 tulis langsung staf memakai jam server, bukan 09.30 kiriman klien; dibuktikan uji-0118
select uji_nilai('Tulis langsung 09.30 Senin: terlambat tetap dihitung database (30)', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-14', 'late_minutes')$q$, '30');
-- [/hanya-saat-migrasi]
select uji_nilai('Bukti Selasa tak bisa diubah staf (tetap tak terverifikasi, tanpa jarak pulang)', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-08', 'location_unverified') || '|' || coalesce(uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-08', 'check_out_distance_m'), 'null')$q$, 'true|null');
select uji_nilai('Jadwal Rizal tak bisa ditimpa Rizal (RLS pengaturan toko)', $q$select (settings -> 'workSchedules' ? 'a0000000-0000-4000-8000-000000000003')::text from organizations limit 1$q$, 'true');

-- ---------- Pemilik: koreksi jam, jadwal ikut dihitung ulang ----------
set local role authenticated;
select uji_coba('Pemilik mengoreksi jam masuk Senin ke 08.55', '11111111-1111-4111-8111-111111111111',
  $q$update attendance set check_in = '08:55' where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-07'$q$, true);
reset role;
select uji_nilai('Koreksi ke 08.55: tidak terlambat lagi', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'late_minutes')$q$, '0');
set local role authenticated;
select uji_coba('Pemilik mengoreksi ke 09.40', '11111111-1111-4111-8111-111111111111',
  $q$update attendance set check_in = '09:40' where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-07'$q$, true);
select uji_coba('Pemilik mengabsenkan Dimas manual dengan bukti sendiri', '11111111-1111-4111-8111-111111111111',
  $q$insert into attendance (org_id, employee_id, employee_name, date, status, check_in, location_unverified, check_in_distance_m) values (current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000004', 'Dimas Teknisi', '2026-12-10', 'hadir', '09:00', false, 7)$q$, true);
select uji_coba('Pemilik mengubah baris jadi izin: jam dan bukti dibersihkan', '11111111-1111-4111-8111-111111111111',
  $q$update attendance set status = 'izin' where employee_id = 'a0000000-0000-4000-8000-000000000003' and date = '2026-12-09'$q$, true);
reset role;
select uji_nilai('Koreksi ke 09.40: terlambat 40 menit', $q$select uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-07', 'late_minutes')$q$, '40');
select uji_nilai('Absen manual Pemilik tak dibatasi', $q$select uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-10', 'location_unverified') || '|' || uji_baris('a0000000-0000-4000-8000-000000000004', '2026-12-10', 'check_in_distance_m')$q$, 'false|7');
select uji_nilai('Izin: tanpa jam, tanpa terlambat, tanpa bukti', $q$select coalesce(uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-09', 'check_in'), 'null') || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-09', 'late_minutes') || '|' || uji_baris('a0000000-0000-4000-8000-000000000003', '2026-12-09', 'location_unverified')$q$, 'null|0|false');

-- ---------- toleransi 0 dan tanpa toleransi ----------
update organizations set settings = settings || '{"lateToleranceMinutes":0}'::jsonb;
select uji_nilai('Toleransi 0: 09.01 terlambat 1 menit', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '09:01')::text$q$, '1');
select uji_nilai('Toleransi 0: 09.00 tepat waktu', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '09:00')::text$q$, '0');
update organizations set settings = settings - 'lateToleranceMinutes';
select uji_nilai('Tanpa nilai toleransi dianggap 0', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '09:01')::text$q$, '1');
update organizations set settings = settings || '{"lateToleranceMinutes":"abc"}'::jsonb;
select uji_nilai('Toleransi rusak dianggap 0', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '09:01')::text$q$, '1');
select uji_nilai('Jam masuk bentuk salah: 0', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '9:5')::text$q$, '0');
update organizations set settings = settings || '{"lateToleranceMinutes":10}'::jsonb;
select uji_nilai('Jadwal rusak (jam bukan HH:MM) dianggap libur', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000004', '2026-12-07', '23:00')::text$q$, '0');

-- ---------- hak akses pembantu ----------
set local role authenticated;
select uji_coba('Pembantu hitung terlambat tertutup bagi klien', '33333333-3333-4333-8333-333333333333', $q$select attendance_late_minutes(current_setting('uji.org')::uuid, 'a0000000-0000-4000-8000-000000000003', '2026-12-07', '09:30')$q$, false, 'permission denied');
select uji_coba('Pembantu titik tertutup bagi klien', '33333333-3333-4333-8333-333333333333', $q$select * from attendance_point(current_setting('uji.org')::uuid, null)$q$, false, 'permission denied');

reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin raise notice 'UJI 0115 LULUS'; end $$;
rollback;
