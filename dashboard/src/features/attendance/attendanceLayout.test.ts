import { describe, expect, it } from 'vitest';
import pageTsx from './AttendancePage.tsx?raw';
import appCss from '@/styles/app.css?raw';
import teamTsx from '@/features/settings/TeamSettings.tsx?raw';
import migration from '../../../supabase/migrations/0115_attendance_schedule_and_distance.sql?raw';
import { id } from '@/i18n/id';

const cssModules = Object.keys(import.meta.glob('./*.module.css'));

/**
 * Mekanisme halaman Absensi sejak pindah ke dens-ui (L-54). Ukuran sungguhan
 * dicek lewat Playwright dengan teks terburuk; tes ini menjaga mekanismenya.
 */
describe('halaman Absensi', () => {
  it('folder bertailwind: di @source utuh, tanpa CSS Module, satu data-nu di akar halaman', () => {
    expect(appCss).toContain('@source "../features/attendance";');
    expect(cssModules).toEqual([]);
    expect(pageTsx).not.toContain('styles.');
    expect(pageTsx).not.toMatch(/<(Icon|Modal|Card)\b/);
    for (const [, names] of pageTsx.matchAll(/import \{([^}]*)\} from '@\/components\/ui';/g)) {
      for (const n of names.split(',').map((x) => x.trim()).filter(Boolean)) {
        expect(['LoadState', 'loadPending']).toContain(n);
      }
    }
    expect(pageTsx).toContain('<div data-nu className="@container/absen flex flex-col gap-4 bg-transparent">');
    expect(pageTsx.match(/\bdata-nu\b/g)).toHaveLength(1);
  });

  it('rekap dan riwayat bertumpuk lewat container query terukur, bukan @media 768px', () => {
    expect(pageTsx).not.toMatch(/[\s'"`](drawer|narrow|phone|compact):/);
    // Rekap enam kolom muat sampai 490px, riwayat pemilik tujuh kolom sampai 715px.
    expect(pageTsx).toContain("'grid grid-cols-[2fr_0.6fr_0.6fr_0.6fr_0.6fr_1fr] items-center gap-3'");
    expect(pageTsx).toContain('@max-[491px]/absen:grid-cols-5');
    expect(pageTsx).toContain('@max-[491px]/absen:[&>:first-child]:col-span-full');
    expect(pageTsx).toContain("const LEDGER_STACK = '@max-[716px]/absen:grid-cols-2");
    expect(pageTsx).toContain("const LEDGER_HEAD_STACK = '@max-[716px]/absen:hidden';");
    expect(pageTsx).toContain('grid-cols-[1.2fr_1.6fr_0.8fr_0.8fr_0.8fr_0.8fr_0.9fr]');
    // Aksi pemilik pindah ke kolom kanan saat bertumpuk.
    expect(pageTsx).toContain("const ACTIONS = 'flex items-center justify-end gap-2 @max-[716px]/absen:col-start-2';");
  });

  it('panel jam navy tanpa layar LCD; tombol absen masuk menonjol di atas navy', () => {
    expect(pageTsx).toContain('rounded-2xl bg-primary px-6 py-5 text-primary-foreground');
    expect(pageTsx).toContain('text-[length:clamp(2.4rem,7cqi,3.6rem)]');
    expect(pageTsx).toContain('<Button size="lg" variant="highlight" onClick={checkIn}');
    expect(pageTsx).not.toMatch(/readout-|scanline|text-shadow/);
  });

  it('jendela koreksi: FormDialog + Field, fokus awal lewat data-autofocus, hapus mati selama diproses', () => {
    expect(pageTsx).toContain('<FormDialog');
    expect(pageTsx).toContain('id="attendance-edit"');
    expect(pageTsx).toContain('form="attendance-edit"');
    expect(pageTsx).not.toMatch(/\bautoFocus\b/);
    expect(pageTsx.match(/data-autofocus/g)).toHaveLength(2);
    expect(pageTsx).toContain('loading={deleting}');
    expect(pageTsx).toContain('if (!toDelete || deleting) return;');
  });

  it('status hadir paling sunyi; izin, sakit, alpha berlencana', () => {
    expect(pageTsx).toContain('hadir: null,');
    expect(pageTsx).toContain("izin: 'info',");
    expect(pageTsx).toContain("sakit: 'warning',");
    expect(pageTsx).toContain("alpha: 'destructive-soft',");
  });
});

/** L-79 (P18.7, P29): jadwal, terlambat, lokasi tidak terverifikasi, hanya jarak. */
describe('Absensi: jadwal, terlambat, lokasi (L-79)', () => {
  it('GPS gagal bukan galat: absen jalan dengan lokasi kosong dan berpesan "tidak terverifikasi"', () => {
    expect(pageTsx).toContain('await getCurrentPosition().catch(');
    expect(pageTsx).toContain("'attendance.checkedInUnverified'");
    expect(pageTsx).toContain("'attendance.checkedInVerified'");
    expect(pageTsx).toContain("'attendance.lateNote'");
    expect(pageTsx).toContain("'attendance.checkedOutUnverified'");
  });

  it('koordinat tak dipakai lagi di klien; hanya jarak, terlambat, dan penanda lokasi', () => {
    expect(pageTsx).not.toMatch(/checkInLat|checkInLng|google\.com\/maps/);
    expect(pageTsx).toContain('a.checkInDistanceM');
    expect(pageTsx).toContain('a.locationUnverified');
    expect(pageTsx).toContain('a.lateMinutes');
    expect(pageTsx).toContain('r.lateDays');
    expect(pageTsx).toContain('r.unverifiedDays');
  });

  it('tanda terlambat dan lokasi di papan hari ini hanya untuk Pemilik dan yang bersangkutan', () => {
    expect(pageTsx).toContain("(owner || a.employeeId === me?.id) && <AttendanceFlags");
  });

  it('jadwal kerja: tombol dan pengedit di Pengaturan > Tim, tujuh hari, disimpan lewat pengaturan toko', () => {
    expect(teamTsx).toContain('MemberScheduleEditor');
    expect(teamTsx).toContain('WEEK_DAYS.map');
    expect(teamTsx).toContain('setMemberSchedule(employeeId, r.value)');
    expect(teamTsx).toContain("t('attendance.schedule.button')");
    expect(teamTsx.match(/type="time"/g)).toHaveLength(2);
  });

  it('teks sama dengan AFD F-10 dan netral tanpa sapaan', () => {
    expect(id['attendance.checkedInVerified']).toBe('Masuk {time}, lokasi terverifikasi');
    expect(id['attendance.checkedInUnverified']).toBe('Masuk {time}, lokasi tidak terverifikasi');
    expect(id['attendance.lateNote']).toBe('{base} · Terlambat {n} menit');
    expect(id['attendance.alreadyIn']).toBe('Sudah absen masuk pukul {time}.');
    expect(id['attendance.schedule.incomplete']).toBe('Isi jam masuk dan pulang, atau kosongkan keduanya.');
    expect(id['attendance.schedule.order']).toBe('Jam pulang harus sesudah jam masuk.');
    expect(id['attendance.schedule.saved']).toBe('Jadwal kerja disimpan');
    for (const [k, v] of Object.entries(id).filter(([k]) => k.startsWith('attendance.')))
      expect(v, k).not.toMatch(/\b(Anda|kamu)\b|-mu\b/);
  });

  it('migrasi 0115: radius tetap 100, bukti hanya dari RPC, koordinat dibuang setelah dikonversi, jadwal dari pengaturan toko', () => {
    expect(migration).toContain('c_radius_m constant integer := 100;');
    expect(migration.match(/c_radius_m constant integer := 100;/g)).toHaveLength(2);
    expect(migration).toContain("current_setting('nuara.clock_rpc', true)");
    expect(migration).toContain("'workSchedules' -> p_employee_id::text");
    expect(migration).toContain("'lateToleranceMinutes'");
    expect(migration.indexOf('check_in_distance_m = (')).toBeLessThan(migration.indexOf('drop column check_in_lat'));
    expect(migration).toContain('Posisi % m dari workshop. Absen hanya bisa dalam radius % m.');
    expect(migration).toContain('Sudah absen masuk pukul %.');
  });
});

