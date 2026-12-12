import { describe, expect, it } from 'vitest';
import { netProfitPair } from './netProfit';
import { computeBreakEven } from './overhead';
import { id } from '@/i18n/id';
import { en } from '@/i18n/en';
import { GLOSSARY } from '@/features/glossary/terms';
import pageTsx from '@/features/reports/ReportsPage.tsx?raw';

/**
 * L-100 (P47): Laba bersih = Laba usaha, berdampingan dengan Prive. Angka contoh
 * Pemilik, Desember 2026: laba kotor Rp 4.600.000, beban operasional Rp 3.000.000,
 * Prive Rp 1.000.000.
 */
const SEWA = { category: 'Sewa', amount: 3_000_000 } as const;
const PRIVE = { category: 'Prive', amount: 1_000_000 } as const;

describe('netProfitPair', () => {
  it('contoh Pemilik: laba bersih Rp 1.600.000 di samping Prive Rp 1.000.000, prive tak mengurangi', () => {
    expect(
      netProfitPair({ operating: 1_600_000, hasOverhead: true, running: false, expenses: [SEWA, PRIVE] }),
    ).toEqual({ net: 1_600_000, ownerDraw: 1_000_000, loss: false });
  });

  it('angka laba bersih datang dari laba usaha break-even, dan Prive tak menggesernya', () => {
    const range = { from: '2026-12-01', to: '2026-12-31', today: '2027-01-05', rent: {}, outletIds: ['o1'], startMonth: '2026-01' };
    const rows = [
      { date: '2026-12-03', outletId: null, ...SEWA },
      { date: '2026-12-20', outletId: null, ...PRIVE },
    ];
    const withPrive = computeBreakEven({ ...range, expenses: rows }, 4_600_000, [], rows);
    const withoutPrive = computeBreakEven({ ...range, expenses: rows.slice(0, 1) }, 4_600_000, [], rows.slice(0, 1));
    expect(withPrive?.surplus).toBe(1_600_000);
    expect(withoutPrive?.surplus).toBe(1_600_000);
    expect(
      netProfitPair({ operating: withPrive!.surplus, hasOverhead: withPrive!.overhead.total > 0, running: false, expenses: rows }),
    ).toEqual({ net: 1_600_000, ownerDraw: 1_000_000, loss: false });
  });

  it('beberapa catatan Prive dijumlah; kategori lain, termasuk Modal, tidak ikut', () => {
    const pair = netProfitPair({
      operating: 500_000,
      hasOverhead: true,
      running: false,
      expenses: [PRIVE, { category: 'Prive', amount: 250_000 }, SEWA, { category: 'Modal', amount: 9_000_000 }],
    });
    expect(pair?.ownerDraw).toBe(1_250_000);
  });

  it('tanpa Prive tercatat, Prive Rp 0 (pasangan tetap tampil)', () => {
    expect(netProfitPair({ operating: 800_000, hasOverhead: true, running: false, expenses: [SEWA] })).toEqual({
      net: 800_000,
      ownerDraw: 0,
      loss: false,
    });
  });

  it('rugi: angka negatif dan loss = true; Prive tetap dilaporkan apa adanya', () => {
    expect(netProfitPair({ operating: -400_000, hasOverhead: true, running: false, expenses: [SEWA, PRIVE] })).toEqual({
      net: -400_000,
      ownerDraw: 1_000_000,
      loss: true,
    });
  });

  it('laba tepat nol bukan rugi', () => {
    expect(netProfitPair({ operating: 0, hasOverhead: true, running: false, expenses: [] })?.loss).toBe(false);
  });

  it('periode berjalan: pasangan tidak tampil, Prive tetap di kartu Pengeluaran per Kategori', () => {
    expect(netProfitPair({ operating: 1_600_000, hasOverhead: true, running: true, expenses: [SEWA, PRIVE] })).toBeNull();
  });

  it('tanpa beban operasional tercatat: pasangan tidak tampil, sama dengan baris Laba usaha', () => {
    expect(netProfitPair({ operating: 4_600_000, hasOverhead: false, running: false, expenses: [PRIVE] })).toBeNull();
  });
});

describe('teks L-100', () => {
  it('bunyi yang disetujui Pemilik', () => {
    expect(id['reports.plNet']).toBe('Laba bersih');
    expect(id['reports.plNetLoss']).toBe('Rugi bersih');
    expect(id['reports.plOwnerDraw']).toBe('Prive');
    expect(id['reports.plNetNote']).toBe(
      'Laba bersih sama dengan laba usaha. Prive adalah uang yang diambil pemilik dan tidak mengurangi laba.',
    );
  });

  it('kunci yang sama ada di bahasa Inggris dan tak ada kunci lama yang tersisa', () => {
    for (const k of ['reports.plNet', 'reports.plNetLoss', 'reports.plOwnerDraw', 'reports.plNetPair', 'reports.plNetNote'] as const) {
      expect(en[k], k).toBeTruthy();
      expect(id[k], k).toBeTruthy();
    }
    // Rumus tak berubah: tak ada baris "sisa setelah prive".
    expect(Object.keys(id).filter((k) => /sisa.*prive|afterDraw|afterOwnerDraw/i.test(k))).toEqual([]);
  });

  it('Kamus Istilah: "laba bersih" disebut sekali sebagai sinonim di awal entri Laba Usaha', () => {
    const entry = GLOSSARY.find((g) => g.id === 'laba-usaha');
    expect(entry?.body).toMatch(/^Juga disebut laba bersih\./);
  });
});

describe('kartu Laba Rugi di layar memakai aturan yang sama', () => {
  it('pasangan lahir dari netProfitPair, hanya muncul bila ada hasilnya, dan Prive bertaut ke Kamus', () => {
    expect(pageTsx).toContain("import { netProfitPair } from '@/lib/business/netProfit';");
    expect(pageTsx).toContain('netProfitPair({ operating, hasOverhead, running, expenses: fExpenses })');
    expect(pageTsx).toContain('{netPair && (');
    expect(pageTsx).toContain("t(netPair.loss ? 'reports.plNetLoss' : 'reports.plNet')");
    expect(pageTsx).toContain('<Term id="prive">{t(\'reports.plOwnerDraw\')}</Term>');
    expect(pageTsx).toContain("t('reports.plNetNote')");
  });

  it('dua sel memakai flex-wrap, bukan kolom tetap atau breakpoint, supaya nominal 8 digit tak meluber', () => {
    const start = pageTsx.indexOf('{netPair && (');
    const block = pageTsx.slice(start, pageTsx.indexOf('</ul>', start));
    expect(block).toContain('flex flex-wrap');
    expect(block).not.toMatch(/grid-cols|@min-|@max-|\bmd:|\blg:/);
    expect(block).toContain('whitespace-nowrap');
  });
});
