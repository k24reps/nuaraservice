import { describe, it, expect } from 'vitest';
import { reportDocHtml, type ReportDocData } from './printReport';
import { profitLoss, computeBreakEven } from '@/lib/business/overhead';
import { serviceQuality, salesBreakdown, customerStats, stockValue } from '@/lib/business/reports';
import { id } from '@/i18n/id';
import type { Organization } from '@/data/types';

const org: Organization = {
  id: 'o1',
  name: 'Konter Uji',
  address: 'Jl. Uji 1',
  phone: '0812',
  logoDataUrl: null,
  servicePrefix: 'FM',
  planType: 'standard',
  trialStartedAt: null,
  planExpiredAt: null,
  maxOutlets: 1,
  maxUsers: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const sale = {
  date: '2026-11-03',
  subtotal: 1_000_000,
  total: 900_000,
  voided: false,
  customerId: 'c1',
  customerName: 'Ana',
  lines: [{ itemId: 'lcd', name: 'LCD A', qty: 1, sellPrice: 1_000_000, costPrice: 600_000 }],
};

function doc(over: Partial<ReportDocData> = {}): string {
  const base: ReportDocData = {
    org,
    from: '2026-11-01',
    to: '2026-11-30',
    scopeLabel: 'Semua Cabang',
    verdict: { headline: 'Arus kas bersih Rp 1.', source: 'sumber' },
    summary: { income: 2_000_000, expense: 500_000, net: 1_500_000 },
    comparison: {
      current: { income: 2_000_000, expense: 500_000, net: 1_500_000 },
      previous: { income: 0, expense: 0, net: 0 },
      incomeDelta: null,
      expenseDelta: null,
      netDelta: null,
    },
    noBaseline: true,
    salesTotal: 900_000,
    salesInfo: salesBreakdown([sale], '2026-11-01', '2026-11-30'),
    custStats: customerStats([], [], [sale], new Set(['c1']), '2026-11-01', '2026-11-30'),
    stock: stockValue([{ id: 'bat', name: 'Baterai Diam', stock: 3, costPrice: 100_000, sellPrice: 150_000 }], [sale], [], '2026-11-01', '2026-11-30'),
    target: { revenue: 10_000_000, serviceCount: 20, pace: 0.5 },
    breakEven: null,
    pl: profitLoss({ revenue: 1_100_000, profit: 800_000 }, [sale], []),
    unitsDone: 2,
    running: true,
    trend: [],
    incomeByCategory: [],
    expenseByCategory: [],
    catProfit: [],
    partUsage: [],
    restock: [],
    funnel: [],
    quality: serviceQuality([], []),
    techRows: [],
    pickups: [],
    outletStats: [],
    receivables: [],
    txnRows: [],
  };
  return reportDocHtml({ ...base, ...over });
}

describe('reportDocHtml', () => {
  it('memuat bagian-bagian baru Laporan (14 Nov 2026)', () => {
    const html = doc();
    for (const heading of ['Target Bulan Ini', 'Penjualan Kasir', 'Nilai Stok di Rak', 'Pelanggan Periode Ini', 'Mutu &amp; Kecepatan Servis']) {
      expect(html, heading).toContain(heading);
    }
    // Barang kasir, barang tak bergerak, dan pelanggan teratas tertulis di kertas.
    expect(html).toContain('LCD A');
    expect(html).toContain('Baterai Diam');
    expect(html).toContain('Ana');
  });

  it('catatan pembanding vonis dicetak di baris sendiri, terpisah dari hitungannya (L-95)', () => {
    const verdict = {
      headline: 'Arus kas bersih Rp 1.600.000.',
      source: 'Pemasukan Rp 6.450.000 − Pengeluaran Rp 4.850.000 = Rp 1.600.000',
      note: 'Belum ada periode sebelumnya untuk dibandingkan.',
    };
    const html = doc({ verdict });
    expect(html).toContain('<div class="src num">Pemasukan Rp 6.450.000 − Pengeluaran Rp 4.850.000 = Rp 1.600.000</div>');
    expect(html).toContain('<div class="src">Belum ada periode sebelumnya untuk dibandingkan.</div>');
    // Tanpa catatan, baris itu tidak ada (tak ada baris kosong di kertas).
    const bare = doc({ verdict: { headline: verdict.headline, source: verdict.source } });
    expect(bare).not.toContain('Belum ada periode sebelumnya');
    expect(bare.match(/<div class="src/g)).toHaveLength(1);
  });

  it('target hanya dicetak untuk periode satu bulan kalender', () => {
    expect(doc({ target: { revenue: 10_000_000, serviceCount: 20, pace: null } })).not.toContain('Target Bulan Ini');
  });

  it('tanpa data break-even, struk Laba Rugi tidak dicetak (rentang tak sah)', () => {
    expect(doc()).not.toContain('Laba Rugi');
  });

  it('periode berjalan: struk Laba Rugi menulis jarak ke impas, bukan rugi', () => {
    const breakEven = computeBreakEven(
      {
        expenses: [{ date: '2026-11-01', category: 'Sewa', amount: 2_000_000, outletId: null }],
        from: '2026-11-01',
        to: '2026-11-30',
        today: '2026-11-14',
        rent: {},
        outletIds: ['o1'],
        startMonth: '2026-01',
      },
      800_000,
      [sale],
      [],
    );
    const html = doc({ breakEven, running: true });
    expect(html).toContain('Laba Rugi');
    expect(html).toContain('Kurang untuk menutup beban operasional');
    expect(html).not.toContain('Rugi usaha');
    expect(doc({ breakEven, running: false })).toContain('Rugi usaha');
  });

  it('struk Laba Rugi menulis "Beban operasional", bukan "Overhead" (L-97)', () => {
    const breakEven = computeBreakEven(
      {
        expenses: [{ date: '2026-11-01', category: 'Sewa', amount: 2_000_000, outletId: null }],
        from: '2026-11-01',
        to: '2026-11-30',
        today: '2026-11-30',
        rent: {},
        outletIds: ['o1'],
        startMonth: '2026-01',
      },
      800_000,
      [sale],
      [],
    );
    const html = doc({ breakEven, running: false });
    expect(html).toContain('Beban operasional');
    expect(html).toContain('Laba kotor vs beban operasional periode ini');
    expect(html).not.toMatch(/overhead/i);
  });

  describe('pasangan Laba bersih | Prive (L-100)', () => {
    const range = { from: '2026-12-01', to: '2026-12-31', rent: {}, outletIds: ['o1'], startMonth: '2026-01' };
    const sewa = { date: '2026-12-03', category: 'Sewa', amount: 3_000_000, outletId: null } as const;
    const closed = (serviceProfit: number) =>
      computeBreakEven({ ...range, today: '2027-01-05', expenses: [sewa] }, serviceProfit, [], []);
    const prive = (n: number): [string, number][] => [['Sewa', 3_000_000], ['Prive', n]];

    it('periode tutup: dua baris dan satu catatan setelah baris Laba usaha, angka contoh Pemilik', () => {
      const html = doc({ breakEven: closed(4_600_000), running: false, expenseByCategory: prive(1_000_000) });
      const rows = html.slice(html.indexOf('<table class="pl">'), html.indexOf('</table>'));
      expect(rows).toMatch(/Laba usaha<small[^>]*>[^<]*<\/small><\/td><td class="r num up">Rp\s?1\.600\.000/);
      expect(rows).toMatch(/Laba bersih<\/td><td class="r num up">Rp\s?1\.600\.000/);
      expect(rows).toMatch(/Prive<\/td><td class="r num ">Rp\s?1\.000\.000/);
      expect(rows.indexOf('Laba usaha')).toBeLessThan(rows.indexOf('Laba bersih'));
      expect(rows.indexOf('Laba bersih')).toBeLessThan(rows.indexOf('>Prive<'));
      expect(html).toContain(
        '<p class="note">Laba bersih sama dengan laba usaha. Prive adalah uang yang diambil pemilik dan tidak mengurangi laba.</p>',
      );
    });

    it('rugi: label berganti "Rugi bersih" dan nominalnya bertanda minus', () => {
      const html = doc({ breakEven: closed(2_600_000), running: false, expenseByCategory: prive(500_000) });
      expect(html).toMatch(/Rugi bersih<\/td><td class="r num crit">−Rp\s?400\.000/);
      expect(html).not.toContain('Laba bersih</td>');
    });

    it('periode berjalan dan periode tanpa beban tercatat: tidak dicetak', () => {
      expect(doc({ breakEven: closed(4_600_000), running: true, expenseByCategory: prive(1_000_000) })).not.toContain('Laba bersih');
      expect(doc({ breakEven: null, running: false, expenseByCategory: prive(1_000_000) })).not.toContain('Laba bersih');
    });

    it('tanpa Prive tercatat, barisnya Rp 0', () => {
      const html = doc({ breakEven: closed(4_600_000), running: false, expenseByCategory: [['Sewa', 3_000_000]] });
      expect(html).toMatch(/Prive<\/td><td class="r num ">Rp\s?0/);
    });
  });

  it('Part Terpakai: pembelian luar tertulis per jenis, terpisah dari part stok (L-102)', () => {
    const html = doc({
      partUsage: [
        { name: 'LCD', qty: 3, cost: 1_350_000, outside: true },
        { name: 'LCD', qty: 2, cost: 400_000 },
        { name: '', qty: 1, cost: 35_000, outside: true },
      ],
    });
    expect(html).toContain('LCD · pembelian luar');
    expect(html).toContain('Belum digolongkan · pembelian luar');
    // Part stok bernama sama tetap baris sendiri, tanpa penanda pembelian luar.
    expect(html).toMatch(/<td>LCD\s*<div class="bar-track">/);
    expect(html).toContain('Sparepart dari stok yang sudah dipotong, ditambah pembelian luar per jenis part.');
  });

  it('kaki memuat nama produk yang sama dengan nota dan struk, tanpa merek FixMaster (L-98)', () => {
    const html = doc();
    const foot = html.slice(html.indexOf('<div class="foot">'));
    expect(id['receipt.by']).toBe('NUARA DASHBOARD');
    expect(foot).toContain(`<span>${id['receipt.by']}</span>`);
    expect(foot).toContain('Konter Uji');
    expect(html).not.toMatch(/fixmaster/i);
  });
});

