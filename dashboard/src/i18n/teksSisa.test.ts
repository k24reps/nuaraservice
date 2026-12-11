import { describe, expect, it } from 'vitest';
import { id } from './id';
import { en } from './en';
import { interpolate } from '@/lib/business/notify';
import dashboardRaw from '@/features/dashboard/DashboardPage.tsx?raw';
import reportsRaw from '@/features/reports/ReportsPage.tsx?raw';
import customersRaw from '@/features/customers/CustomersPage.tsx?raw';
import suppliersRaw from '@/features/suppliers/SuppliersPage.tsx?raw';
import calculatorRaw from '@/features/calculator/CalculatorPage.tsx?raw';
import detailRaw from '@/features/services/ServiceDetailPage.tsx?raw';
import servicesRaw from '@/features/services/ServicesPage.tsx?raw';
import printReportRaw from '@/features/reports/printReport.ts?raw';

/**
 * Bunyi teks sisa hasil keputusan Pemilik (P42, L-96). Tes ini mengunci
 * KEPUTUSANNYA (kata, dan apa yang tidak lagi tampil), bukan sekadar kamus.
 */
describe('teks sisa L-96', () => {
  it('Cabang: satu kata "Cabang", tak ada lagi "Outlet" di teks layar', () => {
    expect(id['reports.allOutlets']).toBe('Semua Cabang');
    expect(id['reports.perbandinganAntarOutlet']).toBe('Perbandingan Antar-Cabang');
    expect(id['settingsPage.tabOutlet']).toBe('Cabang');
    expect(id['settingsPage.outletCabang']).toBe('Cabang');
    expect(id['settingsPage.namaOutlet']).toBe('Nama cabang');
    expect(id['onboarding.primaryOutlet']).toBe('Cabang Utama');
    // Yang dilarang nilai yang tampil; nama penampung seperti {outlet} dan nama kunci bukan teks layar.
    const tampil = (v: unknown) => String(v).replace(/\{[^}]*\}/g, '');
    expect(Object.entries(id).filter(([, v]) => /outlet/i.test(tampil(v))).map(([k]) => k)).toEqual([]);
    expect(Object.entries(en).filter(([, v]) => /outlet/i.test(tampil(v))).map(([k]) => k)).toEqual([]);
  });

  it('Cabang: label cabang Dashboard dan chip cakupan Laporan hanya tampil bila ada lebih dari satu cabang', () => {
    expect(dashboardRaw).toContain('const showBranch = outlets.length > 1;');
    expect(dashboardRaw).toMatch(/\{showBranch && \(\s*<div className="grid min-w-0 gap-0.5">/);
    expect(dashboardRaw).not.toContain('outlets[0]?.name');
    // Tanpa baris cabang, "Hari ini" tak lagi memaksa baris sendiri di ponsel (kolom kiri status data).
    expect(dashboardRaw).toMatch(/showBranch &&\s+'@max-\[561px\]\/dashboard:col-span-full/);
    expect(reportsRaw).toMatch(/\{outlets\.length > 1 && \(\s*<span\s+className="inline-flex max-w-full[^"]*"\s+title=\{t\('reports\.cakupanLaporan'\)\}/);
  });

  it('Cabang: cetak Laporan memakai kata yang sama dengan kamus (pembanding label)', () => {
    expect(printReportRaw).toContain("d.scopeLabel === 'Semua Cabang'");
    expect(printReportRaw).toContain("'Perbandingan Antar-Cabang'");
    expect(printReportRaw).not.toContain('Semua Outlet');
    // Label cetak berasal dari kamus: bila keduanya berpisah, catatan "disaring ke" muncul salah.
    expect(id['reports.allOutlets']).toBe('Semua Cabang');
  });

  it('Perlu Tindakan: kapital di awal, baris bawah hanya fakta, tujuan tak lagi tampil', () => {
    for (const k of [
      'estimateUndecided', 'estimateRejected', 'outOfStock', 'lowStock', 'awaitingPickup',
      'cancelledUnreturned', 'handedUnpaid', 'linkUnsent',
    ]) {
      for (const dict of [id, en]) {
        const v = dict[`dashboard.alert.${k}` as keyof typeof id] as string;
        expect(v.charAt(0), k).toBe(v.charAt(0).toUpperCase());
      }
    }
    expect(interpolate(id['dashboard.ageDays'], { days: '3' })).toBe('Tertua 3 hari');
    expect(id['dashboard.ageToday']).toBe('Sejak hari ini');
    // Tujuan hanya di aria-label pembaca layar; baris bawah memuat umur saja.
    expect(dashboardRaw).toContain("aria-label={`${alert.count} ${message}${ageText ? `, ${ageText}` : ''}. ${action}`}");
    expect(dashboardRaw).toContain('{ageText && <small className="text-xs text-muted-foreground">{ageText}</small>}');
    expect(dashboardRaw).not.toContain('`${ageText} · ${action}`');
  });

  it('Dashboard: kalimat catatan kas dihapus (penjelasan lewat ikon Kamus)', () => {
    expect('dashboard.cashNote' in id).toBe(false);
    expect('dashboard.cashNote' in en).toBe(false);
    expect(dashboardRaw).not.toContain('dashboard.cashNote');
    expect(dashboardRaw).toContain('<Term id="arus-kas-bersih">');
    expect(dashboardRaw).toContain('<Term id="laba-servis">');
  });

  it('Stok: satu kata "stok" menggantikan "inventori"', () => {
    expect(id['dashboard.alert.openInventory']).toBe('Periksa stok');
    expect(id['partPicker.title']).toBe('Ambil Sparepart dari Stok');
    expect(id['partPicker.noInventory']).toBe('Stok masih kosong. Tambahkan barang di menu Kasir & Stok.');
    expect(id['serviceDetail.stockRestored']).toBe('Stoknya dikembalikan.');
    expect(id['nav.inventory']).toBe('Stok');
    expect(Object.entries(id).filter(([, v]) => /inventori/i.test(String(v))).map(([k]) => k)).toEqual([]);
  });

  it('Absensi: shift terbuka berkata "belum absen keluar"', () => {
    expect(interpolate(id['attendance.openShifts'], { n: '1' })).toBe('1 belum absen keluar');
    expect(id['attendance.openShifts']).not.toMatch(/blm/);
  });

  it('Pelanggan: ringkasan bernama jelas, "Ditampilkan" hanya saat disaring, tanpa kode ID', () => {
    expect(id['customers.statTotal']).toBe('Semua Pelanggan');
    expect(id['customers.statRepeat']).toBe('Servis Lebih dari Sekali');
    expect(id['customers.statRepeatHint']).toMatch(/lebih dari satu tiket/);
    expect(id['customers.statShown']).toBe('Ditampilkan');
    expect(id['customers.paidServices']).toBe('Nilai Tiket Lunas');
    expect(id['customers.services']).toBe('Servis');
    for (const k of ['Total', 'Repeat', 'Shown']) {
      expect(`customers.stat${k}Short` in id).toBe(false);
      expect(`customers.stat${k}Short` in en).toBe(false);
    }
    expect(customersRaw).toContain("...(filtered ? [{ label: t('customers.statShown'), value: rows.length }] : [])");
    expect(customersRaw).not.toMatch(/ID-\{c\.id/);
    expect(customersRaw).not.toContain('short:');
  });

  it('Supplier: kode VND-xxxxxx tak lagi tampil', () => {
    expect(suppliersRaw).not.toMatch(/VND-/);
  });

  it('Kalkulator: baris markup disembunyikan bila modal kosong', () => {
    expect(calculatorRaw).toMatch(/\{result\.markup !== null && \(\s*<>\s*<dt className="text-muted-foreground">\{t\('quote\.ownerMarkup'\)\}<\/dt>/);
    expect(calculatorRaw).not.toContain('result.markup === null ? <EmptyValue />');
  });

  it('Detail tiket: tahap dilewati tegak, kapital di awal', () => {
    expect(id['serviceDetail.skipped']).toBe('Dilewati');
    expect(detailRaw).not.toContain("skipped && 'italic'");
    expect(detailRaw).toContain('<span className="font-mono text-xs text-muted-foreground">');
  });

  it('Daftar Servis: estimasi berwarna teks biasa dan tak tebal, awalan "Est." tetap', () => {
    expect(interpolate(id['services.estimateShort'], { amount: 'Rp 500.000' })).toBe('Est. Rp 500.000');
    expect(servicesRaw).toContain('<span className="whitespace-nowrap font-mono text-xs text-foreground" title={t(\'services.estimateHint\')}>');
    expect(servicesRaw).not.toMatch(/font-semibold[^"]*"\s+title=\{t\('services\.estimateHint'\)\}/);
  });

  it('en memuat kunci baru yang sama', () => {
    expect(en['customers.statRepeatHint']).toBeTruthy();
    expect(en['attendance.openShifts']).toContain('{n}');
  });
});
