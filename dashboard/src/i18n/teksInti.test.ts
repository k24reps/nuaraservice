import { describe, expect, it } from 'vitest';
import { id } from './id';
import { en } from './en';
import { interpolate } from '@/lib/business/notify';
import posPageRaw from '@/features/pos/PosPage.tsx?raw';
import posCatalogRaw from '@/features/pos/PosCatalog.tsx?raw';

/**
 * Bunyi teks inti hasil keputusan Pemilik (P41, L-95): Servis, Kasir, Laporan.
 * Tes ini mengunci KEPUTUSANNYA, bukan sekadar kamus; kamus lama yang tertinggal
 * (kunci "Short" ringkasan Servis, "Live", "impas") dijaga tidak muncul lagi.
 */
describe('teks inti L-95', () => {
  it('Servis: filter lingkup memakai bahasa tindakan konter', () => {
    expect(id['services.scopeOpen']).toBe('Belum beres');
    expect(id['services.stalled']).toBe('Perlu ditindak');
    expect(id['services.moreFilters']).toBe('Filter');
    // Penjelasan aturannya tetap ada, memuat ketiga ambang.
    expect(id['services.stalledHint']).toMatch(/konfirmasi biaya ≥ 2 hari/);
    expect(id['services.stalledHint']).toMatch(/dikerjakan ≥ 3 hari/);
    expect(id['services.stalledHint']).toMatch(/siap diambil ≥ 7 hari/);
  });

  it('Servis: kartu ringkasan satu nama untuk semua lebar, tiap kartu berpenjelasan', () => {
    expect(id['services.statTotal']).toBe('Semua Tiket');
    expect(id['services.statInProcess']).toBe('Dikerjakan');
    expect(id['services.statAwaiting']).toBe('Siap Diambil');
    expect(id['services.statDone']).toBe('Selesai');
    for (const k of ['Total', 'InProcess', 'Awaiting', 'Done']) {
      expect(id[`services.stat${k}Hint` as keyof typeof id]).toBeTruthy();
      expect(`services.stat${k}Short` in id).toBe(false);
      expect(`services.stat${k}Short` in en).toBe(false);
    }
    // "Selesai" mencakup Lunas: penjelasannya harus menyebut itu.
    expect(id['services.statDoneHint']).toContain('lunas');
  });

  it('Servis: modal dan profit berlabel, tombol part bertulis', () => {
    expect(id['services.modalLabel']).toBe('Modal');
    expect(id['services.profitLabel']).toBe('Profit');
    expect(id['services.addPartShort']).toBe('+ Part');
    expect('services.modalAria' in id).toBe(false);
    expect('services.profitAria' in id).toBe(false);
  });

  it('Kasir: panel total berkata Belum dibayar lalu Lunas; stok menyebut batas minimum', () => {
    expect(id['pos.lcdUnpaid']).toBe('Belum dibayar');
    expect(id['pos.lcdPaid']).toBe('Lunas');
    expect('pos.lcdLive' in id).toBe(false);
    expect(posPageRaw).toContain("done ? t('pos.lcdPaid') : t('pos.lcdUnpaid')");
    expect(interpolate(id['pos.minStock'], { n: '2' })).toBe('batas min 2');
    expect(posCatalogRaw).toContain("t('pos.minStock')");
  });

  it('Laporan: istilah "impas" diganti kalimat biasa, sumber hitungan berlabel', () => {
    expect(id['reports.plRunningShort']).toBe('Kurang untuk menutup beban operasional');
    expect(id['reports.plRunningSurplus']).toBe('Surplus setelah beban operasional');
    expect(id['reports.noBaseline']).toBe('Belum ada periode sebelumnya untuk dibandingkan.');
    expect(id['reports.netSource']).toBe('Pemasukan {income} − Pengeluaran {expense} = {net}');
  });

  it('en memuat kunci baru yang sama (kamus bahasa tak boleh pincang)', () => {
    for (const k of [
      'services.modalLabel', 'services.profitLabel', 'services.addPartShort', 'services.statTotalHint',
      'services.statInProcessHint', 'services.statAwaitingHint', 'services.statDoneHint', 'pos.lcdUnpaid',
      'reports.netSource',
    ] as const) {
      expect(en[k], k).toBeTruthy();
    }
  });
});
