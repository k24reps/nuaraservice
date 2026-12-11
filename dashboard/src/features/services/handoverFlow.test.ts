import { describe, expect, it } from 'vitest';
import detailRaw from './ServiceDetailPage.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import modalRaw from './HandoverModal.tsx?raw';
import dashboardRaw from '../dashboard/DashboardPage.tsx?raw';
import statusModalRaw from './StatusModal.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0111_handover_with_balance.sql?raw';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const detail = lf(detailRaw);
const list = lf(listRaw);
const modal = lf(modalRaw);
const dashboardPage = lf(dashboardRaw);
const statusModal = lf(statusModalRaw);
const sql = lf(migrationRaw);

/**
 * Serah dengan sisa tagihan (F-07.5, L-74b, P23.4, P24.1). Aturan murninya diuji di
 * services.test.ts, kartu di dashboard.test.ts, dan penegakan di database di
 * scripts/simulasi/uji-0111.sql; di sini yang dikunci: teks sesuai AFD, pesan server = kamus,
 * dan syarat di layar.
 */
describe('teks sesuai AFD (F-07)', () => {
  it('dialog, kartu, dan saringan', () => {
    expect(idDict['handover.title']).toBe('Serahkan dengan sisa tagihan?');
    expect(idDict['handover.body']).toBe('{no} masih punya sisa tagihan {amount}.');
    expect(idDict['handover.reason']).toBe('Alasan (wajib)');
    expect(idDict['handover.reasonRequired']).toBe('Isi alasan serah dengan sisa tagihan.');
    expect(idDict['handover.confirm']).toBe('Serahkan');
    expect(idDict['handover.historyNote']).toBe('Diserahkan dengan sisa tagihan {amount}: {reason}');
    expect(idDict['dashboard.alert.handedUnpaid']).toBe('Unit diserahkan, belum lunas');
    expect(idDict['services.awaitingHanded']).toBe('Diserahkan, belum lunas');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const key of Object.keys(idDict).filter((k) => k.startsWith('handover.'))) {
      expect(enDict[key as keyof typeof enDict], key).toBeTruthy();
    }
    expect(enDict['dashboard.alert.handedUnpaid']).toBeTruthy();
    expect(enDict['services.awaitingHanded']).toBeTruthy();
    expect(enDict['services.awaitingHandedOffAria']).toBeTruthy();
  });

  it('dialog konfirmasi lama ("Masih ada tagihan ... Tandai sudah diambil?") sudah hilang', () => {
    expect(Object.keys(idDict)).not.toContain('services.unpaidMsg');
    expect(Object.keys(idDict)).not.toContain('serviceDetail.unpaidMsg');
    expect(detail).not.toContain('confirmPickup');
    expect(list).not.toContain('pickupConfirm');
  });
});

describe('cermin klien dan server (0111)', () => {
  it('pesan penolakan di migrasi sama dengan kamus', () => {
    expect(sql).toContain(`raise exception '${idDict['handover.reasonRequired']}'`);
  });

  it('kunci hanya untuk tiket Selesai dengan sisa; alasan dari entri riwayat terakhir yang baru', () => {
    expect(sql).toContain("new.status::text = 'selesai'");
    expect(sql).toContain('coalesce(new.final_cost, 0) - coalesce(new.discount, 0) - coalesce(new.down_payment, 0)');
    expect(sql).toContain("btrim(coalesce(new.history -> -1 ->> 'reason', '')) = ''");
    expect(sql).toContain('jsonb_array_length(coalesce(new.history');
    expect(sql).toContain('if auth.uid() is null then');
  });

  it('hanya penjaga baru: tanpa kolom atau perubahan data', () => {
    expect(sql).toContain('create trigger services_validate_handover');
    expect(sql).not.toMatch(/alter table|insert into|update services|delete from/i);
  });
});

describe('layar', () => {
  it('detail dan daftar membuka dialog alasan lewat handoverDue, bukan konfirmasi biasa', () => {
    expect(detail).toContain('if (handoverDue(service) > 0) {');
    expect(detail).toContain('<HandoverModal open={handoverOpen}');
    expect(list).toContain('if (handoverDue(s) > 0) {');
    expect(list).toMatch(/<HandoverModal\s+open\b/);
  });

  it('dialog: alasan wajib, tiket basi ditolak, dua entri riwayat (tanda ambil biasa + internal beralasan)', () => {
    expect(modal).toContain("if (!why) return setError(t('handover.reasonRequired'));");
    expect(modal).toContain("t('serviceStatus.staleTicket')");
    expect(modal).toContain('note: PICKUP_NOTE, internal: false');
    expect(modal).toMatch(/internal: true,\s*reason: why,/);
    expect(modal).toContain("t('services.pickedToast')");
  });

  it('kartu Beranda khusus Pemilik, menaut ke saringan handed', () => {
    expect(dashboardPage).toContain("'handed-unpaid': {");
    expect(dashboardPage).toContain('isOwner ? handedUnpaidCount(open) : 0');
    expect(list).toContain("handed: { label: 'services.awaitingHanded', aria: 'services.awaitingHandedOffAria' }");
    expect(list).toContain('? isHandedUnpaid(s)');
  });

  it('Express (Lunas + diambil sekaligus) tak melewati kunci: tanda ambil dipasang sesudah Lunas', () => {
    const express = statusModal.slice(statusModal.indexOf('if (express && paying) {'));
    expect(express.indexOf("status: 'lunas'")).toBeGreaterThan(-1);
    expect(express.indexOf("status: 'lunas'")).toBeLessThan(express.indexOf('pickedUp: true'));
  });
});

describe('tawaran WhatsApp sesudah serah kurang bayar (L-93, P39)', () => {
  it('dialog memanggil tawaran sesudah tersimpan, dengan pesan kurang bayar (bukan "Diambil")', () => {
    expect(modal).toContain('WA_OFFER_AFTER_HANDOVER');
    expect(modal.indexOf("toast.success(t('services.pickedToast'))")).toBeLessThan(
      modal.indexOf('onOfferWa?.(WA_OFFER_AFTER_HANDOVER)'),
    );
    expect(modal).not.toContain("onOfferWa?.('diambil')");
  });

  it('detail dan daftar meneruskan tawaran ke offerWa dialog WhatsApp', () => {
    expect(detail).toContain('onOfferWa={offerWa}');
    expect(list).toContain('onOfferWa={(template) => offerWa(handoverFor, template)}');
  });
});
