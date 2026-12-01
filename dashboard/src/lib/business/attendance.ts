/**
 * Logika absensi murni — tanpa DOM, tanpa repository, jadi bisa diuji unit.
 *
 * Cek jarak yang sama berjalan di klien (sekadar petunjuk UX) dan diulang di
 * server oleh RPC `clock_in`/`clock_out`. Yang perlu diingat: geofence hanya
 * menjaga DETIK penulisan. Yang menjaga sisanya adalah trigger
 * `attendance_enforce` (migrasi 0053) — ia menghitung ulang `total_hours` dan
 * melarang karyawan menulis ulang jamnya sendiri lewat REST. Tanpa trigger
 * itu, geofence hanya menentukan di mana baris LAHIR, bukan apa isinya.
 */
import type { Attendance, AttendanceStatus, DaySchedule, Outlet, WeekDay, WeeklySchedule, WorkSchedules } from '@/data/types';
import type { TranslationKey } from '@/i18n';

const EARTH_RADIUS_M = 6_371_000;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Great-circle distance between two lat/lng points in meters (Haversine).
 * Accurate enough for geofences of tens-to-hundreds of meters.
 */
export function distanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Radius absen, tetap (PRD F-10.2, P18.7): tidak bisa diubah di Pengaturan. Cermin konstanta di RPC `clock_in`. */
export const ATTENDANCE_RADIUS_M = 100;

/** Apakah outlet punya titik workshop untuk memverifikasi lokasi absen. */
export function hasGeofence(outlet: Pick<Outlet, 'lat' | 'lng'>): boolean {
  return (
    typeof outlet.lat === 'number' &&
    typeof outlet.lng === 'number' &&
    Number.isFinite(outlet.lat) &&
    Number.isFinite(outlet.lng)
  );
}

/** Kunci label tiap status. Satu sumber untuk modal, tabel, dan rekap. */
export const STATUS_LABEL: Record<AttendanceStatus, TranslationKey> = {
  hadir: 'attendance.status.hadir',
  izin: 'attendance.status.izin',
  sakit: 'attendance.status.sakit',
  alpha: 'attendance.status.alpha',
};

/**
 * Apakah baris ini mewakili hari kerja yang benar-benar dijalani.
 *
 * Bukan sekadar "punya jam masuk": baris izin/sakit/alpha bisa saja punya
 * jam yang terlanjur terisi sebelum statusnya dikoreksi, dan menghitungnya
 * sebagai hari hadir membuat rekap bulanan berbohong ke arah yang
 * menguntungkan karyawan.
 */
export function isWorkedDay(
  r: Pick<Attendance, 'status' | 'checkIn'>,
): boolean {
  return r.status === 'hadir' && !!r.checkIn;
}

/**
 * Jam kerja di atas ambang ini hampir pasti salah ketik — biasanya jam masuk
 * dan keluar tertukar, yang oleh calcHours() dibaca sebagai shift semalaman.
 * Dipakai untuk memperingatkan, bukan menolak: shift malam itu nyata.
 */
export const IMPLAUSIBLE_HOURS = 16;

export interface EmployeeHours {
  employeeId: string;
  employeeName: string;
  /** Hari kerja betulan: berstatus `hadir` dan punya jam masuk. */
  days: number;
  /** Hari tidak masuk, dipecah per alasan — tiga angka ini yang dipakai
   *  pemilik untuk menghitung potongan, dan dulu tidak ada sama sekali. */
  izin: number;
  sakit: number;
  alpha: number;
  totalHours: number;
  /** Hari hadir yang jam masuknya melewati jadwal + toleransi (L-79). */
  lateDays: number;
  /** Hari hadir yang lokasinya tak bisa diverifikasi (L-79). */
  unverifiedDays: number;
  /**
   * Hari hadir yang jam keluarnya tidak pernah tercatat. Hari itu terhitung
   * hadir dengan NOL jam, jadi tanpa angka ini kekurangan upah hanya ketahuan
   * bila pemilik memeriksa baris satu per satu.
   */
  openShifts: number;
}

/**
 * Apakah sebuah tanggal ("YYYY-MM-DD") berada di dalam rentang, inklusif.
 *
 * Perbandingan string bekerja karena formatnya ISO — nol di depan membuat
 * urutan leksikografis sama dengan urutan kronologis. Tidak perlu Date(),
 * dan karenanya tidak ada zona waktu yang bisa menggeser batas periode.
 */
export function withinRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}

/**
 * Baris absensi yang boleh DILIHAT seseorang di riwayat.
 *
 * Hanya pemilik yang melihat seluruh tim. Admin dan karyawan sama-sama
 * melihat barisnya sendiri saja — admin memang manager untuk servis, stok,
 * dan supplier, tapi kehadiran rekan kerjanya bukan urusan operasional.
 *
 * Dipisah ke sini, bukan ditulis inline di komponen, karena ini aturan
 * kerahasiaan yang layak punya test sendiri: kalau `owner` suatu saat
 * tergelincir jadi `isManager`, yang bocor adalah pola kehadiran orang.
 *
 * CATATAN PENTING: ini gerbang TAMPILAN, bukan batas keamanan. Policy
 * `attendance_select` (0028) masih mengizinkan admin membaca semua baris
 * lewat REST, karena `is_org_manager()` mencakup admin. Menutupnya betulan
 * perlu migrasi tersendiri.
 */
export function visibleAttendance<T extends Pick<Attendance, 'employeeId'>>(
  rows: T[],
  viewer: { isOwner: boolean; employeeId: string | null | undefined },
): T[] {
  if (viewer.isOwner) return rows;
  if (!viewer.employeeId) return [];
  return rows.filter((r) => r.employeeId === viewer.employeeId);
}

/**
 * Rekap jam kerja per karyawan untuk rentang tanggal, jam terbanyak dulu.
 *
 * Rentang, bukan bulan kalender: periode gaji toko jarang jatuh persis di
 * tanggal 1–akhir bulan. Yang umum justru 26–25, atau per dua minggu.
 *
 * Menjumlahkan `totalHours` yang tersimpan, jadi shift yang belum di-checkout
 * terhitung sebagai hari hadir dengan nol jam — persis seperti di tabel.
 * ponytail: karyawan tanpa baris di rentang itu tidak muncul di hasil.
 */
export function hoursByEmployee(
  rows: (Pick<
    Attendance,
    'employeeId' | 'employeeName' | 'date' | 'status' | 'checkIn' | 'totalHours'
  > &
    Partial<Pick<Attendance, 'checkOut' | 'lateMinutes' | 'locationUnverified'>>)[],
  from: string,
  to: string,
): EmployeeHours[] {
  // Rentang terbalik menghasilkan nol baris, bukan seluruh riwayat. Kalau
  // pemilik salah urut tanggalnya, tabel kosong itu jujur — angka gaji yang
  // diam-diam mencakup periode salah jauh lebih mahal.
  if (from > to) return [];
  const acc = new Map<string, EmployeeHours>();
  for (const r of rows) {
    if (!r.date || !withinRange(r.date, from, to)) continue;
    const cur = acc.get(r.employeeId) ?? {
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      days: 0,
      izin: 0,
      sakit: 0,
      alpha: 0,
      totalHours: 0,
      lateDays: 0,
      unverifiedDays: 0,
      openShifts: 0,
    };
    cur.employeeName = r.employeeName; // baris terbaru menang saat ganti nama
    if (isWorkedDay(r)) {
      cur.days += 1;
      cur.totalHours += r.totalHours || 0;
      if (!r.checkOut) cur.openShifts += 1;
      if ((r.lateMinutes ?? 0) > 0) cur.lateDays += 1;
      if (r.locationUnverified) cur.unverifiedDays += 1;
    } else if (r.status === 'izin') cur.izin += 1;
    else if (r.status === 'sakit') cur.sakit += 1;
    else if (r.status === 'alpha') cur.alpha += 1;
    acc.set(r.employeeId, cur);
  }
  return [...acc.values()]
    .map((e) => ({ ...e, totalHours: Math.round(e.totalHours * 100) / 100 }))
    .sort((a, b) => b.totalHours - a.totalHours || a.employeeName.localeCompare(b.employeeName));
}

export interface GeofenceCheck {
  /** True when clock-in is allowed at this position. */
  ok: boolean;
  /** Distance to the outlet in meters, or null when no geofence is set. */
  distanceM: number | null;
  reason?: string;
}

/**
 * Validate a clock-in position against the workshop point.
 * - No point configured → ok, but unverifiable (the server saves it with the "tidak terverifikasi" mark).
 * - Point set → ok only within the fixed {@link ATTENDANCE_RADIUS_M}.
 */
export function checkWithinGeofence(
  outlet: Pick<Outlet, 'lat' | 'lng'>,
  pos: { lat: number; lng: number },
): GeofenceCheck {
  if (!hasGeofence(outlet)) return { ok: true, distanceM: null };
  const dist = distanceMeters(outlet.lat!, outlet.lng!, pos.lat, pos.lng);
  if (dist <= ATTENDANCE_RADIUS_M) return { ok: true, distanceM: dist };
  return {
    ok: false,
    distanceM: dist,
    reason: `Posisi ${Math.round(dist)} m dari workshop. Absen hanya bisa dalam radius ${ATTENDANCE_RADIUS_M} m.`,
  };
}

// ---------------------------------------------------------------------------
// Jadwal kerja dan terlambat (L-79, F-08.2, F-10.4). Cermin `attendance_late_minutes` (0115).

/** Urutan hari di layar: Senin sampai Minggu. */
export const WEEK_DAYS: readonly { key: WeekDay; label: TranslationKey }[] = [
  { key: '1', label: 'attendance.day.1' },
  { key: '2', label: 'attendance.day.2' },
  { key: '3', label: 'attendance.day.3' },
  { key: '4', label: 'attendance.day.4' },
  { key: '5', label: 'attendance.day.5' },
  { key: '6', label: 'attendance.day.6' },
  { key: '7', label: 'attendance.day.7' },
];

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const toMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Nomor hari ISO dari tanggal YYYY-MM-DD: "1" Senin ... "7" Minggu (tanpa zona waktu perangkat). */
export function isoWeekday(date: string): WeekDay {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Minggu
  return String(d === 0 ? 7 : d) as WeekDay;
}

/**
 * Menit terlambat: jam masuk dikurangi jam masuk jadwal hari itu, hanya bila melewati jadwal + toleransi
 * (jadwal 09.00, toleransi 10: 09.10 = 0, 09.20 = 20). Tanpa jadwal atau hari libur = 0.
 */
export function lateMinutesFor(
  schedule: WeeklySchedule | undefined,
  date: string,
  checkIn: string | null | undefined,
  toleranceMinutes: number,
): number {
  if (!checkIn || !TIME_RE.test(checkIn)) return 0;
  const slot = schedule?.[isoWeekday(date)];
  if (!slot || !TIME_RE.test(slot.in)) return 0;
  const delay = toMinutes(checkIn) - toMinutes(slot.in);
  return delay > Math.max(0, toleranceMinutes) ? delay : 0;
}

/** Jadwal dari pengaturan toko; entri yang bukan jam HH:MM dibuang (jsonb bisa ditulis tangan). */
export function readWorkSchedules(raw: unknown): WorkSchedules {
  const out: WorkSchedules = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [empId, week] of Object.entries(raw as Record<string, unknown>)) {
    if (!week || typeof week !== 'object') continue;
    const clean: WeeklySchedule = {};
    for (const { key } of WEEK_DAYS) {
      const slot = (week as Record<string, unknown>)[key] as Partial<DaySchedule> | undefined;
      if (slot && typeof slot.in === 'string' && typeof slot.out === 'string' && TIME_RE.test(slot.in) && TIME_RE.test(slot.out))
        clean[key] = { in: slot.in, out: slot.out };
    }
    if (Object.keys(clean).length > 0) out[empId] = clean;
  }
  return out;
}

export type ScheduleResult =
  | { ok: true; value: WeeklySchedule }
  | { ok: false; reason: 'incomplete' | 'order' | 'format'; day: WeekDay };

/**
 * Isian jadwal satu staf (tujuh hari, jam boleh kosong). Hari dengan kedua jam kosong = libur; hanya satu
 * jam terisi ditolak; jam pulang harus sesudah jam masuk.
 */
export function validateSchedule(rows: Record<WeekDay, { in: string; out: string }>): ScheduleResult {
  const value: WeeklySchedule = {};
  for (const { key } of WEEK_DAYS) {
    const inn = rows[key].in.trim();
    const out = rows[key].out.trim();
    if (!inn && !out) continue;
    if (!inn || !out) return { ok: false, reason: 'incomplete', day: key };
    if (!TIME_RE.test(inn) || !TIME_RE.test(out)) return { ok: false, reason: 'format', day: key };
    if (toMinutes(out) <= toMinutes(inn)) return { ok: false, reason: 'order', day: key };
    value[key] = { in: inn, out };
  }
  return { ok: true, value };
}
