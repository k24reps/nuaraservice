import { describe, expect, it } from 'vitest';
import detailRaw from './ServiceDetailPage.tsx?raw';
import modalRaw from './DiscountModal.tsx?raw';
import statusModalRaw from './StatusModal.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0110_service_discount.sql?raw';
import { SERVICE_LIST_COLUMNS } from '@/data/types';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const detail = lf(detailRaw);
const modal = lf(modalRaw);
const statusModal = lf(statusModalRaw);
const sql = lf(migrationRaw);

/**
 * Diskon servis (F-07.2, L-74, P23). Hitungan murninya diuji di services.test.ts, laporan di
 * reports.test.ts, dan penegakan di database di scripts/simulasi/uji-0110.sql; di sini yang
 * dikunci: teks sesuai AFD, pesan server = kamus, dan syarat di layar.
 */
describe('teks sesuai AFD (F-07)', () => {
  it('tombol, dialog, dan notifikasi', () => {
    expect(idDict['discount.action']).toBe('Beri diskon');
    expect(idDict['discount.edit']).toBe('Ubah diskon');
    expect(idDict['discount.title']).toBe('Diskon servis');
    expect(idDict['discount.body']).toBe('Biaya final {cost}, DP {dp}. Diskon maksimal {max}.');
    expect(idDict['discount.field']).toBe('Diskon (Rp)');
    expect(idDict['discount.preview']).toBe('Tagihan {bill} · sisa {remaining}');
    expect(idDict['discount.save']).toBe('Simpan diskon');
    expect(idDict['discount.remove']).toBe('Hapus diskon');
    expect(idDict['discount.saved']).toBe('Diskon disimpan');
    expect(idDict['discount.removed']).toBe('Diskon dihapus');
    expect(idDict['discount.historySet']).toBe('Diskon {amount} oleh {name}');
    expect(idDict['discount.historyRemoved']).toBe('Diskon dihapus ({amount})');
    expect(idDict['stepBack.clearsDiscount']).toBe('Diskon dihapus; isi lagi bila perlu.');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const key of Object.keys(idDict).filter((k) => k.startsWith('discount.'))) {
      expect(enDict[key as keyof typeof enDict], key).toBeTruthy();
    }
    for (const key of ['serviceDetail.discount', 'serviceDetail.bill', 'stepBack.clearsDiscount', 'receipt.line.discount', 'receipt.line.bill'] as const) {
      expect(enDict[key], key).toBeTruthy();
    }
  });
});

describe('cermin klien dan server (0110)', () => {
  it('pesan penolakan di migrasi sama dengan kamus', () => {
    expect(sql).toContain("raise exception 'Diskon hanya bisa diisi saat tiket Selesai.'");
    expect(sql).toContain("raise exception 'Hanya Admin atau Pemilik yang bisa memberi diskon.'");
    expect(sql).toContain("raise exception 'Isi biaya final dulu sebelum memberi diskon.'");
    // "Diskon melebihi sisa tagihan <Rp>." : server memakai fmt_rp, klien {amount} = fmtRp (keduanya "Rp 350.000").
    const tooBig = idDict['discount.tooBig'].replace('{amount}', '%');
    expect(tooBig).toBe('Diskon melebihi sisa tagihan %.');
    expect(sql).toContain(`raise exception '${tooBig}', fmt_rp(`);
  });

  it('fungsi yang ditulis ulang membawa diskon, dan zona waktu settle_service dipasang ulang', () => {
    expect(sql).toContain("v_due := greatest(0, v_final - v_discount - coalesce(v_service.down_payment, 0));");
    expect(sql).toContain("alter function settle_service(uuid, uuid, jsonb, jsonb, uuid, numeric, numeric, uuid) set timezone = 'Asia/Jakarta';");
    for (const fn of ['service_summary', 'service_receivables', 'category_profit', 'customer_service_stats']) {
      expect(sql, fn).toContain(`create or replace function ${fn}(`);
    }
    expect(sql).toContain("coalesce(s.final_cost, 0) - coalesce(s.discount, 0) as final_cost");
  });

  it('kolom daftar tiket memuat kolom diskon (tier3e menjaga daftarnya = kolom tabel)', () => {
    for (const col of ['discount', 'discount_by', 'discount_by_name', 'discount_at']) {
      expect(SERVICE_LIST_COLUMNS.split(','), col).toContain(col);
      expect(sql, col).toContain(col);
    }
  });
});

describe('layar', () => {
  it('detail tiket: tombol hanya bila canGiveDiscount, baris Diskon dan Tagihan hanya bila ada diskon', () => {
    expect(detail).toContain('{canGiveDiscount(role, service) && (');
    expect(detail).toContain("t(discountOf(service) > 0 ? 'discount.edit' : 'discount.action')");
    expect(detail).toContain('{discountOf(service) > 0 && (');
    expect(detail).toContain("t('serviceDetail.discount')");
    expect(detail).toContain("t('serviceDetail.bill')");
    expect(detail).toContain('<DiscountModal open={discountOpen}');
  });

  it('dialog: batas = sisa tagihan, tiket basi ditolak, riwayat internal, tanpa halaman lacak', () => {
    expect(modal).toContain('const limit = discountLimit(service);');
    expect(modal).toContain("fresh.status !== 'selesai'");
    expect(modal).toContain("t('serviceStatus.staleTicket')");
    expect(modal).toMatch(/internal: true,/);
    expect(modal).toContain("status: 'edit'");
  });

  it('Ubah Status memperhitungkan diskon pada sisa, pelunasan, dan kelebihan DP', () => {
    expect(statusModal).toContain('const discount = discountOf(service);');
    expect(statusModal).toContain('settlementAmount(cost, service.downPayment, discount)');
    expect(statusModal).toContain('overpaidAmount(cost, service.downPayment, discount)');
    expect(statusModal).not.toMatch(/settlementAmount\([^)]*service\.downPayment\)/);
    expect(statusModal).not.toMatch(/overpaidAmount\([^)]*service\.downPayment\)/);
  });
});
