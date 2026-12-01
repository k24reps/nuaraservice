import { describe, it, expect } from 'vitest';
import {
  distanceMeters,
  hasGeofence,
  checkWithinGeofence,
  ATTENDANCE_RADIUS_M,
  isoWeekday,
  lateMinutesFor,
  readWorkSchedules,
  validateSchedule,
  hoursByEmployee,
  withinRange,
  visibleAttendance,
  isWorkedDay,
} from './attendance';
import type { Outlet } from '@/data/types';

// Two reference points in Jakarta ~1.5km apart (Monas ↔ Istiqlal area).
const MONAS = { lat: -6.1754, lng: 106.8272 };
const NEARBY = { lat: -6.1758, lng: 106.8276 }; // ~60m away
const FAR = { lat: -6.2, lng: 106.85 }; // a few km away

const mkOutlet = (over: Partial<Outlet>): Pick<Outlet, 'lat' | 'lng'> => ({
  lat: over.lat,
  lng: over.lng,
});

describe('distanceMeters', () => {
  it('is ~0 for identical points', () => {
    expect(distanceMeters(MONAS.lat, MONAS.lng, MONAS.lat, MONAS.lng)).toBeCloseTo(0, 5);
  });

  it('computes a small distance for nearby points', () => {
    const d = distanceMeters(MONAS.lat, MONAS.lng, NEARBY.lat, NEARBY.lng);
    expect(d).toBeGreaterThan(30);
    expect(d).toBeLessThan(120);
  });

  it('computes kilometers for far points', () => {
    const d = distanceMeters(MONAS.lat, MONAS.lng, FAR.lat, FAR.lng);
    expect(d).toBeGreaterThan(2000);
  });

  it('is symmetric', () => {
    const a = distanceMeters(MONAS.lat, MONAS.lng, FAR.lat, FAR.lng);
    const b = distanceMeters(FAR.lat, FAR.lng, MONAS.lat, MONAS.lng);
    expect(a).toBeCloseTo(b, 5);
  });
});

describe('hasGeofence', () => {
  it('false when the workshop point is unset or half-set', () => {
    expect(hasGeofence(mkOutlet({}))).toBe(false);
    expect(hasGeofence(mkOutlet({ lat: -6.1 }))).toBe(false);
    expect(hasGeofence(mkOutlet({ lat: null, lng: null }))).toBe(false);
  });

  // L-79: radius tetap 100 m, jadi titik saja sudah cukup; `geofenceRadiusM` tak dibaca lagi.
  it('true when the point is set, whatever the legacy radius column says', () => {
    expect(hasGeofence(mkOutlet({ lat: -6.1, lng: 106.8 }))).toBe(true);
    expect(hasGeofence({ lat: -6.1, lng: 106.8, geofenceRadiusM: 0 } as Pick<Outlet, 'lat' | 'lng'>)).toBe(true);
  });
});

describe('isWorkedDay', () => {
  it('counts only a `hadir` row that has a check-in', () => {
    expect(isWorkedDay({ status: 'hadir', checkIn: '08:00' })).toBe(true);
    expect(isWorkedDay({ status: 'hadir', checkIn: null })).toBe(false);
  });

  it('rejects izin/sakit/alpha even when a time is left over', () => {
    // Ini kasus nyatanya: baris sudah punya jam masuk dari check-in pagi, lalu
    // manager mengoreksi statusnya jadi izin. Jamnya tidak ikut terhapus.
    expect(isWorkedDay({ status: 'izin', checkIn: '08:00' })).toBe(false);
    expect(isWorkedDay({ status: 'sakit', checkIn: '08:00' })).toBe(false);
    expect(isWorkedDay({ status: 'alpha', checkIn: '08:00' })).toBe(false);
  });
});

describe('hoursByEmployee', () => {
  const rows: Parameters<typeof hoursByEmployee>[0] = [
    { employeeId: 'e1', employeeName: 'Budi', date: '2026-08-01', status: 'hadir', checkIn: '08:00', totalHours: 8 },
    { employeeId: 'e1', employeeName: 'Budi', date: '2026-08-02', status: 'hadir', checkIn: '08:00', totalHours: 7.5 },
    { employeeId: 'e1', employeeName: 'Budi', date: '2026-08-03', status: 'hadir', checkIn: '08:00', totalHours: 0 }, // shift terbuka
    { employeeId: 'e2', employeeName: 'Ani', date: '2026-08-01', status: 'hadir', checkIn: '09:00', totalHours: 6 },
    { employeeId: 'e2', employeeName: 'Ani', date: '2026-07-31', status: 'hadir', checkIn: '09:00', totalHours: 9 }, // bulan lain
    { employeeId: 'e3', employeeName: 'Cici', date: '2026-08-04', status: 'izin', checkIn: null, totalHours: 0 },
  ];

  it('sums hours per employee within the range only', () => {
    const res = hoursByEmployee(rows, '2026-08-01', '2026-08-31');
    expect(res.map((r) => [r.employeeName, r.totalHours, r.days])).toEqual([
      ['Budi', 15.5, 3],
      ['Ani', 6, 1],
      ['Cici', 0, 0],
    ]);
  });

  it('counts absences separately instead of folding them into work days', () => {
    const res = hoursByEmployee(rows, '2026-08-01', '2026-08-31');
    const cici = res.find((r) => r.employeeName === 'Cici')!;
    expect([cici.days, cici.izin, cici.sakit, cici.alpha]).toEqual([0, 1, 0, 0]);
  });

  it('does NOT count a leave day as present even when its times survived', () => {
    // Bug yang diperbaiki: rekap dulu memakai `if (r.checkIn)` saja, jadi baris
    // izin dengan jam sisa terhitung sebagai hari hadir — dan jamnya ikut
    // dijumlahkan. Angka rekapnya condong ke arah yang menguntungkan karyawan.
    const res = hoursByEmployee(
      [
        { employeeId: 'e9', employeeName: 'Dedi', date: '2026-08-05', status: 'izin', checkIn: '08:00', totalHours: 8 },
      ],
      '2026-08-01',
      '2026-08-31',
    );
    expect([res[0].days, res[0].totalHours, res[0].izin]).toEqual([0, 0, 1]);
  });

  it('includes both endpoints', () => {
    // Periode gaji 26–25 mengandalkan ini: kalau salah satu ujung terpotong,
    // sehari upah hilang setiap bulan tanpa ada yang menyadarinya.
    const res = hoursByEmployee(rows, '2026-08-01', '2026-08-01');
    expect(res.map((r) => [r.employeeName, r.totalHours])).toEqual([
      ['Budi', 8],
      ['Ani', 6],
    ]);
  });

  it('spans a month boundary — a payroll period is not a calendar month', () => {
    // 31 Juli sampai 2 Agustus: Ani punya baris di kedua sisi batas bulan.
    const res = hoursByEmployee(rows, '2026-07-31', '2026-08-02');
    const ani = res.find((r) => r.employeeName === 'Ani')!;
    expect([ani.days, ani.totalHours]).toEqual([2, 15]);
  });

  it('returns nothing for a range with no rows', () => {
    expect(hoursByEmployee(rows, '2026-01-01', '2026-01-31')).toEqual([]);
  });

  it('returns nothing when the range is reversed', () => {
    // Diam-diam menukar tanggalnya akan menghitung periode yang TIDAK diminta
    // pemilik. Tabel kosong lebih jujur daripada angka gaji yang salah diam.
    expect(hoursByEmployee(rows, '2026-08-31', '2026-08-01')).toEqual([]);
  });
});

describe('withinRange', () => {
  it('is inclusive on both ends', () => {
    expect(withinRange('2026-08-01', '2026-08-01', '2026-08-31')).toBe(true);
    expect(withinRange('2026-08-31', '2026-08-01', '2026-08-31')).toBe(true);
  });

  it('excludes the days just outside', () => {
    expect(withinRange('2026-07-31', '2026-08-01', '2026-08-31')).toBe(false);
    expect(withinRange('2026-09-01', '2026-08-01', '2026-08-31')).toBe(false);
  });

  it('orders correctly across year and month boundaries', () => {
    // Perbandingan string hanya benar karena formatnya ISO dengan nol di depan.
    expect(withinRange('2026-01-05', '2025-12-26', '2026-01-25')).toBe(true);
    expect(withinRange('2025-12-25', '2025-12-26', '2026-01-25')).toBe(false);
  });
});

describe('visibleAttendance', () => {
  const rows = [
    { employeeId: 'owner1' },
    { employeeId: 'admin1' },
    { employeeId: 'karyawan1' },
    { employeeId: 'karyawan1' },
  ];

  it('pemilik melihat seluruh tim', () => {
    expect(visibleAttendance(rows, { isOwner: true, employeeId: 'owner1' })).toHaveLength(4);
  });

  it('ADMIN hanya melihat barisnya sendiri', () => {
    // Inti perbaikannya. Admin adalah manager untuk servis dan stok, dan
    // gerbang ini dulu memakai isManager() — sehingga admin ikut melihat
    // riwayat kehadiran seluruh rekan kerjanya.
    const res = visibleAttendance(rows, { isOwner: false, employeeId: 'admin1' });
    expect(res).toEqual([{ employeeId: 'admin1' }]);
  });

  it('karyawan hanya melihat barisnya sendiri', () => {
    const res = visibleAttendance(rows, { isOwner: false, employeeId: 'karyawan1' });
    expect(res).toHaveLength(2);
    expect(res.every((r) => r.employeeId === 'karyawan1')).toBe(true);
  });

  it('tanpa identitas: tidak menampilkan apa pun', () => {
    // Sesi yang belum termuat harus gagal ke arah TERTUTUP. Kalau ini
    // mengembalikan semua baris, satu render sebelum sesi siap sudah cukup
    // untuk memperlihatkan absensi satu toko.
    expect(visibleAttendance(rows, { isOwner: false, employeeId: null })).toEqual([]);
    expect(visibleAttendance(rows, { isOwner: false, employeeId: undefined })).toEqual([]);
  });
});

describe('checkWithinGeofence', () => {
  it('allows clock-in when no geofence is configured (legacy)', () => {
    const res = checkWithinGeofence(mkOutlet({}), FAR);
    expect(res.ok).toBe(true);
    expect(res.distanceM).toBeNull();
  });

  it('allows clock-in inside the radius', () => {
    const outlet = mkOutlet({ ...MONAS });
    const res = checkWithinGeofence(outlet, NEARBY);
    expect(res.ok).toBe(true);
    expect(res.distanceM).toBeGreaterThan(0);
  });

  it('rejects clock-in outside the radius with a reason', () => {
    const outlet = mkOutlet({ ...MONAS });
    const res = checkWithinGeofence(outlet, FAR);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/^Posisi \d+ m dari workshop\. Absen hanya bisa dalam radius 100 m\.$/);
    expect(res.distanceM).toBeGreaterThan(ATTENDANCE_RADIUS_M);
  });

  it('radius is fixed at 100 m: 60 m passes, 150 m does not', () => {
    expect(ATTENDANCE_RADIUS_M).toBe(100);
    const outlet = mkOutlet({ ...MONAS });
    expect(checkWithinGeofence(outlet, NEARBY).ok).toBe(true);
    // ~150 m ke utara titik workshop.
    expect(checkWithinGeofence(outlet, { lat: MONAS.lat + 0.00135, lng: MONAS.lng }).ok).toBe(false);
  });
});

describe('isoWeekday (L-79)', () => {
  it('Senin = 1 ... Minggu = 7, tanpa terpengaruh zona waktu perangkat', () => {
    expect(isoWeekday('2026-12-07')).toBe('1');
    expect(isoWeekday('2026-12-12')).toBe('6');
    expect(isoWeekday('2026-12-13')).toBe('7');
  });
});

describe('lateMinutesFor (L-79, cermin attendance_late_minutes 0115)', () => {
  // Simulasi Rizal: jadwal 09.00, toleransi 10 menit; 7 Des 2026 = Senin.
  it('09.20 terlambat 20 menit (dihitung dari jadwal, bukan dari batas toleransi)', () => {
    expect(lateMinutesFor({ '1': { in: '09:00', out: '17:00' } }, '2026-12-07', '09:20', 10)).toBe(20);
  });
  it('09.10 tepat batas toleransi: tidak terlambat; 09.11 terlambat 11 menit', () => {
    const w = { '1': { in: '09:00', out: '17:00' } } as never;
    expect(lateMinutesFor(w, '2026-12-07', '09:10', 10)).toBe(0);
    expect(lateMinutesFor(w, '2026-12-07', '09:11', 10)).toBe(11);
  });
  it('toleransi 0: 09.01 terlambat 1 menit, 09.00 tidak', () => {
    const w = { '1': { in: '09:00', out: '17:00' } } as never;
    expect(lateMinutesFor(w, '2026-12-07', '09:01', 0)).toBe(1);
    expect(lateMinutesFor(w, '2026-12-07', '09:00', 0)).toBe(0);
  });
  it('hari libur, tanpa jadwal, jam salah bentuk, dan datang lebih awal: 0', () => {
    const w = { '1': { in: '09:00', out: '17:00' } } as never;
    expect(lateMinutesFor(w, '2026-12-13', '10:30', 10)).toBe(0); // Minggu tak ada kuncinya
    expect(lateMinutesFor(undefined, '2026-12-07', '11:00', 10)).toBe(0);
    expect(lateMinutesFor(w, '2026-12-07', '9:5', 10)).toBe(0);
    expect(lateMinutesFor(w, '2026-12-07', null, 10)).toBe(0);
    expect(lateMinutesFor(w, '2026-12-07', '08:30', 10)).toBe(0);
  });
});

describe('readWorkSchedules dan validateSchedule (L-79)', () => {
  it('membuang entri yang bukan jam HH:MM dan staf tanpa hari valid', () => {
    expect(
      readWorkSchedules({
        a: { '1': { in: '09:00', out: '17:00' }, '2': { in: '9:00', out: '17:00' }, '9': { in: '09:00', out: '17:00' } },
        b: { '1': { in: 'x', out: 'y' } },
        c: 'rusak',
      }),
    ).toEqual({ a: { '1': { in: '09:00', out: '17:00' } } });
    expect(readWorkSchedules(null)).toEqual({});
  });

  const blank = () => Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map((d) => [d, { in: '', out: '' }])) as never;
  it('hari tanpa jam = libur', () => {
    const rows = blank() as Record<string, { in: string; out: string }>;
    rows['1'] = { in: '09:00', out: '17:00' };
    expect(validateSchedule(rows as never)).toEqual({ ok: true, value: { '1': { in: '09:00', out: '17:00' } } });
    expect(validateSchedule(blank())).toEqual({ ok: true, value: {} });
  });
  it('satu jam saja ditolak; jam pulang sebelum atau sama dengan jam masuk ditolak', () => {
    const one = blank() as Record<string, { in: string; out: string }>;
    one['3'] = { in: '09:00', out: '' };
    expect(validateSchedule(one as never)).toEqual({ ok: false, reason: 'incomplete', day: '3' });
    const order = blank() as Record<string, { in: string; out: string }>;
    order['2'] = { in: '17:00', out: '09:00' };
    expect(validateSchedule(order as never)).toEqual({ ok: false, reason: 'order', day: '2' });
    order['2'] = { in: '09:00', out: '09:00' };
    expect(validateSchedule(order as never)).toMatchObject({ ok: false, reason: 'order' });
  });
});

describe('hoursByEmployee — shift yang belum ditutup', () => {
  it('menghitungnya sebagai hari hadir nol jam, dan menandainya', () => {
    const [row] = hoursByEmployee(
      [
        { employeeId: 'e1', employeeName: 'Sari', date: '2026-06-02', status: 'hadir', checkIn: '08:00', checkOut: '17:00', totalHours: 9 },
        { employeeId: 'e1', employeeName: 'Sari', date: '2026-06-03', status: 'hadir', checkIn: '08:00', checkOut: null, totalHours: 0 },
      ],
      '2026-06-01',
      '2026-06-30',
    );
    expect(row).toMatchObject({ days: 2, totalHours: 9, openShifts: 1 });
  });
});

describe('hoursByEmployee: terlambat dan lokasi tidak terverifikasi (L-79)', () => {
  it('menghitung hari hadir yang terlambat dan yang lokasinya tak terverifikasi', () => {
    const base = { employeeId: 'e1', employeeName: 'Rizal', status: 'hadir' as const, checkIn: '09:20', checkOut: '17:00', totalHours: 7.6 };
    const [row] = hoursByEmployee(
      [
        { ...base, date: '2026-12-07', lateMinutes: 20 },
        { ...base, date: '2026-12-08', lateMinutes: 0, locationUnverified: true },
        { ...base, date: '2026-12-09', lateMinutes: 11, locationUnverified: true },
        { ...base, date: '2026-12-10' },
        { ...base, date: '2026-12-11', status: 'izin' as const, lateMinutes: 5, locationUnverified: true },
      ],
      '2026-12-01',
      '2026-12-31',
    );
    expect(row).toMatchObject({ days: 4, lateDays: 2, unverifiedDays: 2 });
  });
});
