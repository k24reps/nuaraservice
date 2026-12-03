/**
 * TIER 3V: jadwal kerja, terlambat, lokasi tidak terverifikasi, hanya jarak (migrasi 0115, L-79).
 *
 * Keputusan Pemilik P18.7 dan P29 (PRD F-10): radius tetap 100 m; GPS ditolak tetap tersimpan dengan tanda;
 * terlambat = jam masuk melewati jadwal + toleransi, dihitung database; hanya jarak yang disimpan.
 *
 * Jam server tak bisa diatur dari klien, jadi terlambat diuji lewat penulisan Pemilik pada tanggal lampau
 * (trigger menghitungnya dari jam masuk, tanggal, dan jadwal). Padanan lengkap dengan jam palsu:
 * scripts/simulasi/uji-0115.sql (PostgreSQL 16 lokal). Berkas ini baru bisa dijalankan setelah proyek
 * Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let outletId: string;

// 5 Jan 2026 = Senin, 11 Jan = Minggu, 12 Jan = Senin.
const MON = '2026-01-05';
const SUN = '2026-01-11';
const MON2 = '2026-01-12';

const addRow = (date: string, checkIn: string, extra: Record<string, unknown> = {}) =>
  ctx.ownerA.client
    .from('attendance')
    .insert({
      org_id: ctx.orgA,
      employee_id: ctx.karyawanA.membershipId,
      employee_name: 'Karyawan A',
      date,
      status: 'hadir',
      check_in: checkIn,
      ...extra,
    })
    .select('id, late_minutes, location_unverified, check_in_distance_m')
    .single();

d('tier3v: jadwal, terlambat, lokasi (0115)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
    const { data, error } = await ctx.admin
      .from('outlets')
      .insert({ org_id: ctx.orgA, name: 'Uji Jadwal', is_primary: true, lat: -6.9175, lng: 107.5321 })
      .select('id')
      .single();
    if (error || !data) throw new Error(`outlet uji: ${error?.message}`);
    outletId = data.id as string;
    const assign = await ctx.ownerA.client.rpc('set_member_outlets', { p_member_id: ctx.karyawanA.membershipId, p_outlet_ids: [outletId] });
    if (assign.error) throw new Error(assign.error.message);
    const org = await ctx.admin.from('organizations').select('settings').eq('id', ctx.orgA).single();
    const settings = {
      ...((org.data?.settings as Record<string, unknown>) ?? {}),
      lateToleranceMinutes: 10,
      workSchedules: {
        [ctx.karyawanA.membershipId as string]: Object.fromEntries(['1', '2', '3', '4', '5', '6'].map((k) => [k, { in: '09:00', out: '17:00' }])),
      },
    };
    expect((await ctx.ownerA.client.from('organizations').update({ settings }).eq('id', ctx.orgA)).error).toBeNull();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('jadwal 09.00, toleransi 10: 09.20 terlambat 20 menit, 09.10 tepat waktu, hari libur tidak terlambat', async () => {
    const late = await addRow(MON, '09:20');
    expect(late.error).toBeNull();
    expect(late.data?.late_minutes).toBe(20);
    const edge = await addRow(MON2, '09:10');
    expect(edge.data?.late_minutes).toBe(0);
    const off = await addRow(SUN, '10:30');
    expect(off.data?.late_minutes).toBe(0);
  });

  it('Pemilik mengoreksi jam masuk: terlambat dihitung ulang database', async () => {
    const { data } = await ctx.admin.from('attendance').select('id').eq('employee_id', ctx.karyawanA.membershipId).eq('date', MON).single();
    const fixed = await ctx.ownerA.client.from('attendance').update({ check_in: '08:55' }).eq('id', data!.id).select('late_minutes').single();
    expect(fixed.data?.late_minutes).toBe(0);
    const later = await ctx.ownerA.client.from('attendance').update({ check_in: '09:40' }).eq('id', data!.id).select('late_minutes').single();
    expect(later.data?.late_minutes).toBe(40);
  });

  it('GPS gagal: absen tetap tersimpan, bertanda tak terverifikasi, tanpa jarak', async () => {
    const r = await ctx.karyawanA.client.rpc('clock_in', {
      p_org_id: ctx.orgA, p_outlet_id: outletId, p_employee_id: ctx.karyawanA.membershipId, p_lat: null, p_lng: null,
    });
    expect(r.error).toBeNull();
    const row = await ctx.admin.from('attendance').select('location_unverified, check_in_distance_m').eq('id', r.data as string).single();
    expect(row.data?.location_unverified).toBe(true);
    expect(row.data?.check_in_distance_m).toBeNull();
  });

  it('pulang di luar radius ditolak dengan pesan jarak; pulang di dalam radius menyimpan jarak', async () => {
    const { data } = await ctx.admin
      .from('attendance')
      .select('id')
      .eq('employee_id', ctx.karyawanA.membershipId)
      .is('check_out', null)
      .is('deleted_at', null)
      .order('date', { ascending: false })
      .limit(1)
      .single();
    const far = await ctx.karyawanA.client.rpc('clock_out', { p_attendance_id: data!.id, p_lat: -6.912, p_lng: 107.5321 });
    expect(far.error?.message).toMatch(/dari workshop\. Absen hanya bisa dalam radius 100 m\./);
    const near = await ctx.karyawanA.client.rpc('clock_out', { p_attendance_id: data!.id, p_lat: -6.9176, p_lng: 107.5321 });
    expect(near.error).toBeNull();
    const row = await ctx.admin.from('attendance').select('check_out_distance_m').eq('id', data!.id).single();
    expect(Number(row.data?.check_out_distance_m)).toBeLessThanOrEqual(30);
  });

  it('staf yang menulis barisnya sendiri langsung tak bisa mengaku terverifikasi, dan jam diambil dari server', async () => {
    // Sejak 0118 (G) tulis langsung oleh staf hanya untuk hari ini dan jam masuk dari server, jadi
    // "tepat waktu" tak bisa dipalsukan lewat jam kiriman. Hari ini menurut WIB, sama dengan fm_local_now().
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const forgedIn = '00:00';
    // Satu absen per karyawan per hari (0054): tes clock_in di atas sudah membuat baris hari ini.
    await ctx.admin.from('attendance').delete().eq('org_id', ctx.orgA).eq('employee_id', ctx.karyawanA.membershipId).eq('date', today);
    const forged = await ctx.karyawanA.client
      .from('attendance')
      .insert({
        org_id: ctx.orgA,
        employee_id: ctx.karyawanA.membershipId,
        employee_name: 'Karyawan A',
        date: today,
        status: 'hadir',
        check_in: forgedIn,
        location_unverified: false,
        check_in_distance_m: 5,
        late_minutes: 0,
      })
      .select('check_in, late_minutes, location_unverified, check_in_distance_m')
      .single();
    expect(forged.error).toBeNull();
    expect(forged.data).toMatchObject({ location_unverified: true, check_in_distance_m: null });
    expect(forged.data?.check_in).toMatch(/^\d{2}:\d{2}/);
    expect(forged.data?.check_in).not.toBe(forgedIn);
  });

  it('staf tak bisa menulis absen untuk tanggal lampau lewat REST', async () => {
    const past = await ctx.karyawanA.client.from('attendance').insert({
      org_id: ctx.orgA,
      employee_id: ctx.karyawanA.membershipId,
      employee_name: 'Karyawan A',
      date: '2026-01-19',
      status: 'hadir',
      check_in: '09:30',
    });
    expect(past.error?.message).toContain('Absen hanya untuk hari ini.');
  });

  it('koordinat tak lagi punya kolom; pembantu internal tertutup bagi klien', async () => {
    expect((await ctx.admin.from('attendance').select('check_in_lat').limit(1)).error).not.toBeNull();
    const helper = await ctx.karyawanA.client.rpc('attendance_late_minutes', {
      p_org_id: ctx.orgA, p_employee_id: ctx.karyawanA.membershipId, p_date: MON, p_check_in: '09:30',
    });
    expect(helper.error).not.toBeNull();
  });
});
