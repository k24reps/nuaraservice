import { describe, expect, it } from 'vitest';
import detailRaw from './ServiceDetailPage.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import statusModalRaw from './StatusModal.tsx?raw';
import trackingRaw from '../tracking/TrackingPage.tsx?raw';
import dashboardRaw from '../dashboard/DashboardPage.tsx?raw';
import clientRaw from '../../data/supabase-client.ts?raw';
import migrationRaw from '../../../supabase/migrations/0109_cancelled_unreturned_count.sql?raw';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const detail = lf(detailRaw);
const list = lf(listRaw);
const statusModal = lf(statusModalRaw);
const tracking = lf(trackingRaw);
const dashboardPage = lf(dashboardRaw);
const client = lf(clientRaw);
const sql = lf(migrationRaw);

/**
 * Tiket Dibatalkan yang unitnya belum diserahkan memakai nama Dikembalikan
 * (L-73, P18.4, P22). Logika murninya diuji di services.test.ts dan
 * dashboard.test.ts, hitungan server di scripts/simulasi/uji-0109.sql; di sini
 * yang dikunci: teks sesuai AFD, syarat di layar, dan batas langkah ini.
 */
describe('teks staf sesuai AFD (F-02)', () => {
  it('tombol, penanda, notifikasi, dan kartu memakai nama Dikembalikan', () => {
    expect(idDict['serviceDetail.markReturned']).toBe('Tandai dikembalikan');
    expect(idDict['serviceDetail.returned']).toBe('Dikembalikan');
    expect(idDict['serviceDetail.notReturned']).toBe('Belum dikembalikan');
    expect(idDict['services.returned']).toBe('Dikembalikan');
    expect(idDict['services.notReturned']).toBe('Belum dikembalikan');
    expect(idDict['services.returnHint']).toBe('Klik untuk menandai sudah dikembalikan');
    expect(idDict['services.unreturnHint']).toBe('Klik untuk membatalkan tanda dikembalikan');
    expect(idDict['services.returnedToast']).toBe('Ditandai sudah dikembalikan');
    expect(idDict['services.unreturnedToast']).toBe('Tanda dikembalikan dibatalkan');
    expect(idDict['services.returnFailed']).toBe('Gagal memperbarui tanda dikembalikan');
    expect(idDict['serviceDetail.unreturned']).toBe('Tanda dikembalikan dibatalkan');
    expect(idDict['services.awaitingReturn']).toBe('Belum dikembalikan');
    expect(idDict['dashboard.alert.cancelledUnreturned']).toBe('Unit dibatalkan, belum dikembalikan');
  });

  it('teks tiket Selesai dan Lunas tidak berubah', () => {
    expect(idDict['serviceDetail.markPickedUp']).toBe('Tandai Diambil');
    expect(idDict['serviceDetail.pickedUp']).toBe('Sudah diambil');
    expect(idDict['services.notPickedUp']).toBe('Belum diambil');
    expect(idDict['services.awaiting']).toBe('Menunggu diambil');
    expect(idDict['dashboard.alert.awaitingPickup']).toBe('Unit menunggu diambil');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const key of [
      'serviceDetail.markReturned',
      'serviceDetail.returned',
      'serviceDetail.notReturned',
      'serviceDetail.unreturned',
      'services.returned',
      'services.notReturned',
      'services.returnHint',
      'services.unreturnHint',
      'services.returnedToast',
      'services.unreturnedToast',
      'services.returnFailed',
      'services.awaitingReturn',
      'services.awaitingReturnOffAria',
      'dashboard.alert.cancelledUnreturned',
    ] as const) {
      expect(enDict[key], key).toBeTruthy();
    }
  });
});

describe('layar staf', () => {
  it('detail tiket: nama menurut jenis tiket, tombol hanya Admin dan Pemilik, tanpa peringatan tagihan', () => {
    expect(detail).toContain("const returning = handoverKind(service) === 'return';");
    expect(detail).toContain("t('serviceDetail.markReturned')");
    expect(detail).toContain('...(isManager && (isUncollected(service) || service.pickedUp)');
    expect(detail).toContain("t(returning ? 'serviceDetail.notReturned' : 'serviceDetail.notPickedUp')");
    expect(detail).toContain("t(returning ? 'serviceDetail.returned' : 'serviceDetail.pickedUp')");
    // Alasan serah (L-74b) hanya untuk tiket Selesai yang masih punya sisa (P18.4: Batal tidak terkunci).
    expect(detail).toContain('if (handoverDue(service) > 0) {');
  });

  it('daftar Servis: saringan return, penanda, petunjuk, dan notifikasi menurut jenis tiket', () => {
    expect(list).toContain("useState<'all' | 'awaiting' | 'return' | 'handed' | 'link'>(start.pickup)");
    expect(list).toContain('? isAwaitingPickup(s)');
    expect(list).toContain('? isAwaitingReturn(s)');
    expect(list).toContain('? isHandedUnpaid(s)');
    expect(list).toContain(': isLinkUnsent(s)');
    expect(list).toContain("if (!s.pickedUp && !isUncollected(s)) return null;");
    expect(list).toContain("const ret = handoverKind(s) === 'return';");
    expect(list).toContain('t(PICKUP_CHIP[pickupFilter].label)');
    expect(list).toContain("return: { label: 'services.awaitingReturn', aria: 'services.awaitingReturnOffAria' }");
    // Alasan serah juga hanya untuk tiket Selesai di daftar.
    expect(list).toContain('if (handoverDue(s) > 0) {');
  });

  it('riwayat staf dan halaman lacak (sejak L-77) sama-sama memakai historyKindForStaff; nota tetap Diambil sampai L-78', () => {
    expect(detail).toContain('historyKindForStaff(h, history)');
    expect(statusModal).toContain('historyKindForStaff(h, history)');
    expect(tracking).toContain('historyKindForStaff(');
    expect(tracking).not.toMatch(/\bhistoryKind\(/);
  });

  it('catatan tersimpan tetap sama: tak ada catatan riwayat baru untuk tanda dikembalikan', () => {
    expect(detail).toContain('note: nowPicked ? PICKUP_NOTE : UNPICK_NOTE');
    expect(list).toContain('note: nowPicked ? PICKUP_NOTE : UNPICK_NOTE');
  });

  it('kartu Beranda membuka daftar dengan saringan return', () => {
    expect(dashboardPage).toContain("'cancelled-unreturned': {");
    expect(dashboardPage).toContain("message: 'dashboard.alert.cancelledUnreturned'");
  });
});

describe('aturan serah hanya untuk tiket Selesai (L-74b)', () => {
  it('handoverDue nol untuk Batal, Lunas, dan unit yang sudah diserahkan', async () => {
    const { handoverDue } = await import('@/lib/business/services');
    const base = { pickedUp: false, finalCost: 450_000, downPayment: 100_000 };
    expect(handoverDue({ ...base, status: 'selesai' })).toBe(350_000);
    expect(handoverDue({ ...base, status: 'batal' })).toBe(0);
    expect(handoverDue({ ...base, status: 'lunas' })).toBe(0);
    expect(handoverDue({ ...base, status: 'selesai', pickedUp: true })).toBe(0);
  });
});

describe('server (0109)', () => {
  it('awaiting_pickup hanya Selesai dan Lunas; cancelled_unreturned hanya Batal yang belum diambil', () => {
    const awaiting = sql.slice(sql.indexOf("'awaiting_pickup'"), sql.indexOf("'cancelled_unreturned'"));
    expect(awaiting).toContain("status in ('selesai', 'lunas')");
    expect(awaiting).not.toContain("'batal'");
    const returned = sql.slice(sql.indexOf("'cancelled_unreturned'"), sql.indexOf("'done'"));
    expect(returned).toContain("status = 'batal'");
    expect(returned).toContain('not coalesce(picked_up, false)');
  });

  it('klien memetakan kolom baru dan membaca server lama sebagai nol', () => {
    expect(client).toContain('cancelledUnreturned: Number(r.cancelled_unreturned ?? 0)');
  });

  it('hanya fungsi baca-saja: tanpa kolom atau perubahan data', () => {
    expect(sql).toContain('create or replace function service_summary(');
    expect(sql).toContain('security invoker');
    expect(sql).not.toMatch(/alter table|insert into|update services|delete from/i);
  });
});
