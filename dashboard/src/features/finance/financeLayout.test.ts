import { describe, expect, it } from 'vitest';
import pageTsx from './FinancePage.tsx?raw';
import panelTsx from './BalancePanel.tsx?raw';
import appCss from '@/styles/app.css?raw';

const modalSources = import.meta.glob(['./*Modal.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const cssModules = Object.keys(import.meta.glob('./*.module.css'));

/**
 * Mekanisme halaman Keuangan (L-52) dan lima modalnya (L-63) sejak pindah ke
 * dens-ui.
 */
describe('halaman Keuangan', () => {
  it('folder bertailwind: di @source utuh, tanpa CSS Module, satu data-nu di akar halaman', () => {
    expect(appCss).toContain('@source "../features/finance";');
    expect(appCss).not.toContain('@source "../features/finance/');
    expect(cssModules).toEqual([]);
    for (const src of [pageTsx, panelTsx, ...Object.values(modalSources)]) {
      expect(src).not.toContain('styles.');
      expect(src).not.toContain('.module.css');
      for (const [, names] of src.matchAll(/import \{([^}]*)\} from '@\/components\/ui';/g)) {
        for (const n of names.split(',').map((x) => x.trim()).filter(Boolean)) {
          expect(['LoadState', 'loadPending', 'Term']).toContain(n);
        }
      }
    }
    expect(pageTsx).toContain('<div data-nu className="@container/finance flex flex-col gap-4 bg-transparent phone:gap-3">');
    expect(pageTsx.match(/\bdata-nu\b/g)).toHaveLength(1);
    // Panel saldo hidup di dalam akar halaman itu: tanpa data-nu sendiri.
    expect(panelTsx).not.toMatch(/\bdata-nu\b/);
  });

  it('lima modal: FormDialog, fokus awal lewat data-autofocus', () => {
    expect(Object.keys(modalSources)).toHaveLength(5);
    for (const [file, src] of Object.entries(modalSources)) {
      expect(src, file).toContain('<FormDialog');
      expect(src, file).not.toMatch(/\bautoFocus\b/);
      expect(src, file).toContain('data-autofocus');
    }
  });

  it('kategori catat tetap bergrup; readout hitung saldo turun jadi baris di jendela sempit', () => {
    expect(modalSources['./EntryModal.tsx']).toContain('groups={categoryGroups}');
    expect(modalSources['./CountModal.tsx']).toContain('<div className="@container/count">');
    expect(modalSources['./CountModal.tsx']).toContain('@max-[421px]/count:grid-cols-1');
  });

  it('pita buku kas: kolom aksi tetap dua tombol, baris turun dua tingkat lewat container query', () => {
    // Kolom aksi tetap supaya tepi kanan nominal tak melompat antarbaris.
    expect(pageTsx).toContain("grid-cols-[minmax(0,1fr)_auto_var(--tape-btns)] [grid-template-areas:'body_amount_btns']");
    expect(pageTsx).toContain('[--tape-btns:82px] pointer-coarse:[--tape-btns:90px]');
    expect(pageTsx).toContain("@max-[561px]/finance:[grid-template-areas:'body_body'_'amount_btns']");
    // Arus bersih per hari sejajar kolom nominal.
    expect(pageTsx).toContain('pr-[calc(1.25rem+var(--tape-btns)+0.75rem)]');
  });

  it('panel saldo (L-94, susunan B): strip sel, persamaan bulan, rincian saldo; susunan mengikuti lebar wadah, bukan layar', () => {
    expect(pageTsx).toContain('<BalancePanel');
    expect(pageTsx).toContain('onPickWallet={pickWallet}');
    expect(pageTsx).toContain('monthLabel={monthLabel}');
    // Strip: sel dengan garis tipis (bayangan dalam, tanpa petak kosong berwarna); di wadah sempit dua kolom,
    // Total satu baris penuh, dan wallet terakhir yang sendirian di barisnya melebar penuh.
    expect(panelTsx).toContain('grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]');
    expect(panelTsx).toContain('shadow-[inset_-1px_-1px_0_0_var(--color-border)]');
    expect(panelTsx).toContain('@max-[641px]/finance:last:even:col-span-2');
    expect(panelTsx).not.toContain('gap-px bg-border');
    expect(panelTsx).toContain('@max-[641px]/finance:grid-cols-2');
    expect(panelTsx).toContain('@max-[641px]/finance:col-span-2');
    expect(panelTsx).toContain('aria-pressed={picked}');
    // Rincian: terbuka sendiri hanya bila wadah lebar (diukur), tabel berperan ARIA dan satu DOM untuk dua bentuk.
    expect(panelTsx).toContain('const WIDE_FROM = 642;');
    expect(panelTsx).toContain('getBoundingClientRect().width');
    expect(panelTsx).toContain('role="table"');
    expect(panelTsx).toContain('@max-[641px]/finance:before:content-[attr(data-label)]');
    expect(panelTsx).toContain('@max-[641px]/finance:sr-only');
    // Arus non-operasional beda arah: tak ada jumlah gabungan.
    expect(panelTsx).not.toMatch(/outside\.reduce|outside\.map\([^)]*\)\.reduce/);
    expect(panelTsx).not.toMatch(/[\s'"](narrow|compact):/);
    expect(pageTsx).not.toMatch(/[\s'"](narrow|compact):/);
    // Susunan A (baris wallet yang membuka persamaan, baris "Di luar arus kas") sudah diganti.
    expect(panelTsx).not.toContain("'finance.viewLedger'");
    expect(panelTsx).not.toContain("'finance.outsideFlow'");
    expect(pageTsx).not.toContain('grid-cols-[repeat(auto-fit,minmax(170px,1fr))]');
    expect(pageTsx).not.toContain("t('finance.countShort')");
  });

  it('aksi (L-94): Pengeluaran dan Pemasukan menonjol; di wadah lebar Transfer, Bayar Gaji, Hitung saldo berbaris langsung, di wadah sempit satu menu Lainnya', () => {
    const start = pageTsx.indexOf('<BalancePanel');
    const area = pageTsx.slice(start, pageTsx.indexOf('id="buku-kas"'));
    const menu = area.slice(area.indexOf('<DropdownMenu>'), area.indexOf('</DropdownMenu>'));
    const direct = area.slice(area.indexOf("setModalKind('income')"), area.indexOf('<DropdownMenu>'));
    // Tombol langsung: tiga, tersembunyi di wadah sempit; pemicu menu tersembunyi di wadah lebar.
    expect(direct.match(/@max-\[641px\]\/finance:hidden/g)).toHaveLength(3);
    expect(direct).toContain('setTransferOpen(true);');
    expect(direct).toContain('setPayrollOpen(true);');
    expect(direct).toContain('setCountOpen(true)');
    expect(menu).toContain('@min-[642px]/finance:hidden');
    // Menu Lainnya tetap berisi tiga aksi itu; dialognya dibuka sesudah menu tertutup (fokus kembali ke Lainnya).
    expect(menu).toContain("t('finance.moreActions')");
    expect(menu.match(/afterMenu\.current = \(\) =>/g)).toHaveLength(3);
    expect(menu).toContain('onCloseAutoFocus');
    expect(menu).not.toMatch(/onSelect=\{\(\) => (setTransferOpen|setPayrollOpen|setCountOpen)\(/);
    // Dua aksi utama lebih dulu: Pengeluaran lalu Pemasukan, sebelum tombol langsung.
    expect(area.indexOf("setModalKind('expense')")).toBeGreaterThan(-1);
    expect(area.indexOf("setModalKind('expense')")).toBeLessThan(area.indexOf("setModalKind('income')"));
    expect(pageTsx).toContain('@max-[361px]/finance:[&_svg]:hidden');
  });

  it('filter kategori tetap bergrup (Radix Select tak menerima value kosong)', () => {
    expect(pageTsx).toContain("const ALL_CATEGORIES = '__semua__';");
    expect(pageTsx).toContain('<SelectGroup key={g.key}>');
    expect(pageTsx).toContain('setCategoryFilter(v === ALL_CATEGORIES ? null : v);');
  });

  it('konfirmasi batal transfer dan hapus catatan mati selama diproses', () => {
    expect(pageTsx).toContain('loading={voiding}');
    expect(pageTsx).toContain('loading={deleting}');
  });
});
