import { describe, it, expect } from 'vitest';
import {
  trendMode,
  trendSeries,
  trendGeometry,
  transactionRows,
  profitByDeviceCategory,
  profitByBrand,
  zeroCostItems,
  damageRanking,
  damageCategories,
  sparepartUsage,
  partUsageKey,
  partUsageLabel,
  restockSuggestions,
  stageCounts,
  stageFunnel,
  pickupDate,
  NO_STAGE_COUNTS,
  completionDate,
  avgTurnaroundDays,
  ratioDelta,
  periodComparison,
  previousWindow,
  comparisonWindows,
  outletComparison,
  receivablesAging,
  agingFromRows,
  serviceQuality,
  technicianProfit,
  awaitingPickup,
  salesBreakdown,
  periodPreset,
  customerStats,
  stockValue,
  monthTargetPace,
} from './reports';
import type {
  Service,
  InventoryItem,
  Sale,
  ServiceSparepart,
  IncomeCategory,
  ExpenseCategory,
} from '@/data/types';

const inc = (
  date: string,
  amount: number,
  over: Partial<{
    category: IncomeCategory;
    description: string;
    outletId: string | null;
  }> = {},
) => ({
  date,
  amount,
  category: 'Servis' as IncomeCategory,
  description: '',
  outletId: null as string | null,
  ...over,
});
const exp = (
  date: string,
  amount: number,
  over: Partial<{
    category: ExpenseCategory;
    description: string;
    outletId: string | null;
  }> = {},
) => ({
  date,
  amount,
  category: 'Sparepart' as ExpenseCategory,
  description: '',
  outletId: null as string | null,
  ...over,
});

const part = (over: Partial<ServiceSparepart>): ServiceSparepart => ({
  itemId: over.itemId ?? 'i1',
  name: over.name ?? 'LCD',
  qty: over.qty ?? 1,
  costPrice: over.costPrice ?? 50000,
  sellPrice: over.sellPrice ?? 80000,
  deducted: over.deducted ?? true,
  kind: over.kind ?? 'inventory',
  ...(over.partType !== undefined ? { partType: over.partType } : {}),
});

const svc = (over: Partial<Service>): Service => ({
  id: over.id ?? 's1',
  orgId: 'o1',
  outletId: over.outletId ?? null,
  serviceNo: over.serviceNo ?? 'FM-0001',
  customerId: 'c1',
  customerName: over.customerName ?? 'Budi',
  customerPhone: '08',
  category: over.category ?? 'HP',
  device: 'iPhone',
  complaint: '',
  accessories: '',
  status: over.status ?? 'selesai',
  technicianId: null,
  technicianName: over.technicianName ?? 'Andi',
  estimateCost: over.estimateCost ?? 0,
  finalCost: over.finalCost ?? 100000,
  downPayment: over.downPayment ?? 0,
  spareparts: over.spareparts ?? [],
  warrantyServiceUntil: null,
  warrantyPartsUntil: null,
  pickedUp: false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: over.history ?? [],
  completedAt: over.completedAt,
  archived: false,
  createdAt: over.createdAt ?? '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  deletedAt: null,
  ...over,
});

const item = (over: Partial<InventoryItem>): InventoryItem => ({
  id: over.id ?? 'i1',
  orgId: 'o1',
  outletId: null,
  name: over.name ?? 'LCD',
  category: 'Layar',
  sku: 'SKU1',
  stock: over.stock ?? 5,
  minStock: over.minStock ?? 2,
  costPrice: 50000,
  sellPrice: 80000,
  supplierId: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
});

describe('trendMode', () => {
  it('uses daily buckets for short ranges', () => {
    expect(trendMode('2026-06-01', '2026-06-30')).toBe('day');
  });
  it('uses weekly buckets for medium ranges', () => {
    expect(trendMode('2026-01-01', '2026-04-01')).toBe('week');
  });
  it('uses monthly buckets for long ranges', () => {
    expect(trendMode('2025-01-01', '2026-01-01')).toBe('month');
  });
});

describe('trendSeries', () => {
  it('buckets income and expense by day', () => {
    const series = trendSeries(
      [inc('2026-06-01', 100), inc('2026-06-01', 50), inc('2026-06-03', 200)],
      [exp('2026-06-02', 30)],
      '2026-06-01',
      '2026-06-03',
    );
    expect(series).toHaveLength(3);
    expect(series[0]).toMatchObject({ income: 150, expense: 0, net: 150 });
    expect(series[1]).toMatchObject({ income: 0, expense: 30, net: -30 });
    expect(series[2]).toMatchObject({ income: 200, expense: 0, net: 200 });
  });
  it('groups into months for long ranges', () => {
    const series = trendSeries(
      [inc('2025-01-15', 100), inc('2025-03-10', 200)],
      [],
      '2025-01-01',
      '2026-01-01',
    );
    expect(series).toHaveLength(13);
    expect(series[0].income).toBe(100);
    expect(series[2].income).toBe(200);
  });
  it('menandai hari yang belum terjadi, bukan menganggapnya nol', () => {
    const series = trendSeries([inc('2026-11-02', 100)], [], '2026-11-01', '2026-11-05', '2026-11-03');
    expect(series.map((p) => p.future)).toEqual([false, false, false, true, true]);
  });
  it('bulan berjalan pada rentang panjang tidak dianggap masa depan', () => {
    const series = trendSeries([], [], '2026-06-01', '2027-02-28', '2026-11-14');
    expect(series.map((p) => p.future)).toEqual([false, false, false, false, false, false, true, true, true]);
  });
});

// Grafik di layar dan grafik di laporan PDF menggambar dari fungsi ini. Kalau
// ia berbeda di antara keduanya, pemilik mengarsipkan bentuk yang bukan yang
// ia lihat — dan kertas tidak bisa memperbaiki diri.
describe('trendGeometry', () => {
  const pts = [
    { label: 'A', income: 0, expense: 50, net: -50 },
    { label: 'B', income: 100, expense: 0, net: 100 },
  ];

  it('memetakan nilai tertinggi ke atas plot dan nol ke garis dasar', () => {
    const g = trendGeometry(pts);
    expect(g.max).toBe(100);
    expect(g.y(100)).toBeCloseTo(g.pad.top);
    expect(g.y(0)).toBeCloseTo(g.pad.top + g.plotH);
    expect(g.x(0)).toBeCloseTo(g.pad.left);
    expect(g.x(1)).toBeCloseTo(g.pad.left + g.plotW);
  });

  it('menutup arsiran pemasukan ke garis dasar', () => {
    expect(trendGeometry(pts).incArea.endsWith('Z')).toBe(true);
    expect(trendGeometry([]).incArea).toBe('');
  });

  it('menjarangkan label sumbu X maksimal 8 dan tidak pernah bagi nol', () => {
    const many = Array.from({ length: 31 }, (_, i) => ({
      label: String(i),
      income: 0,
      expense: 0,
      net: 0,
    }));
    expect(trendGeometry(many).xLabels.length).toBeLessThanOrEqual(8);
    // Semua nilai nol: max dipaksa 1, jadi y() tetap angka sah.
    expect(Number.isFinite(trendGeometry(many).y(0))).toBe(true);
    // Satu titik diletakkan di tengah, bukan NaN dari pembagian (n-1) = 0.
    expect(trendGeometry([pts[0]]).x(0)).toBeCloseTo(
      trendGeometry([pts[0]]).pad.left + trendGeometry([pts[0]]).plotW / 2,
    );
  });

  it('garis berhenti di hari ini; sisa sumbu tetap ada', () => {
    const withFuture = [...pts, { label: 'C', income: 0, expense: 0, net: 0, future: true }];
    const g = trendGeometry(withFuture);
    // Tiga ember di sumbu, tapi jalur hanya melewati dua titik.
    expect(g.incPath.split(' L ').length).toBe(2);
    expect(g.nowX).toBeCloseTo(g.x(1));
    expect(g.incArea).toContain(`L ${g.x(1)} `);
    expect(trendGeometry(pts).nowX).toBeNull();
  });

  it('menghormati ukuran khusus dokumen cetak', () => {
    const g = trendGeometry(pts, { width: 760, height: 200 });
    expect(g.width).toBe(760);
    expect(g.plotH).toBe(200 - g.pad.top - g.pad.bottom);
  });
});

describe('transactionRows', () => {
  it('signs amounts and sorts newest first', () => {
    const rows = transactionRows([inc('2026-06-01', 100)], [exp('2026-06-05', 40)]);
    expect(rows[0]).toMatchObject({
      date: '2026-06-05',
      type: 'Pengeluaran',
      amount: -40,
    });
    expect(rows[1]).toMatchObject({ date: '2026-06-01', type: 'Pemasukan', amount: 100 });
  });
});

describe('profitByDeviceCategory', () => {
  it('groups realized (Diambil) services by category with profit; selesai belum diambil excluded', () => {
    const result = profitByDeviceCategory([
      svc({
        category: 'HP',
        finalCost: 200000,
        pickedUp: true,
        spareparts: [part({ qty: 1, costPrice: 50000 })],
      }),
      svc({ id: 's2', category: 'HP', status: 'lunas', finalCost: 100000, pickedUp: true }),
      svc({ id: 's3', category: 'Laptop', finalCost: 300000, pickedUp: true }),
      svc({ id: 's4', category: 'HP', status: 'pengerjaan', finalCost: 999999, pickedUp: true }), // excluded
      svc({ id: 's5', category: 'HP', status: 'selesai', finalCost: 888888 }), // selesai belum diambil: belum masuk omzet (L-80)
    ]);
    const hp = result.find((r) => r.category === 'HP')!;
    expect(hp.count).toBe(2);
    expect(hp.revenue).toBe(300000);
    expect(hp.profit).toBe(250000); // (200k-50k) + 100k
  });

  it('counts DP kept on a cancelled ticket as revenue, not as a unit', () => {
    const batal = (refund: number | undefined, over: Partial<Service> = {}) =>
      svc({
        id: `b${refund}`,
        status: 'batal',
        downPayment: 100000,
        finalCost: 0,
        history: [{ at: '2026-06-02T03:00:00.000Z', status: 'batal', by: 'e1', byName: 'A', note: '', internal: false, refund }],
        ...over,
      });
    const result = profitByDeviceCategory([
      batal(30000, { spareparts: [part({ costPrice: 20000, deducted: true }), part({ costPrice: 99000, deducted: false })] }),
      batal(100000), // DP dikembalikan penuh, tak ada biaya → tidak ikut
      batal(undefined), // tiket lama: DP ditahan tak diketahui → tidak ikut
    ]);
    expect(result).toEqual([{ category: 'HP', count: 0, revenue: 70000, profit: 50000 }]);
  });
});

describe('profitByBrand (L-105, PRD F-12.7)', () => {
  const taken = (id: string, brand: string | undefined, over: Partial<Service> = {}) =>
    svc({ id, brand, status: 'selesai', pickedUp: true, finalCost: 100000, ...over });
  const batal = (id: string, brand: string, over: Partial<Service> = {}) =>
    svc({
      id,
      brand,
      status: 'batal',
      downPayment: 100000,
      finalCost: 0,
      history: [{ at: '2026-06-02T03:00:00.000Z', status: 'batal', by: 'e1', byName: 'A', note: '', internal: false, refund: 50000 }],
      ...over,
    });

  it('menggabung ejaan tanpa peka huruf besar kecil dan spasi; ejaan terbanyak yang tampil', () => {
    const rows = profitByBrand([
      taken('a', 'Samsung', { finalCost: 450000, spareparts: [part({ qty: 1, costPrice: 100000 })] }),
      taken('b', 'samsung', { finalCost: 300000 }),
      taken('c', '  Samsung ', { finalCost: 200000 }),
    ]);
    expect(rows).toEqual([{ brand: 'Samsung', count: 3, revenue: 950000, profit: 850000 }]);
  });

  it('sama banyak: urutan kode karakter menang; spasi ganda di dalam merek disamakan', () => {
    const rows = profitByBrand([
      taken('a', 'Acer'),
      taken('b', 'ACER'),
      taken('c', 'Western  Digital', { category: 'Laptop' }),
      taken('d', 'western digital', { category: 'Elektronik' }),
    ]);
    expect(rows.map((r) => [r.brand, r.count])).toEqual([
      ['ACER', 2],
      ['Western Digital', 2],
    ]);
  });

  it('tanpa merek (kosong atau tak ada di tiket lama) selalu terakhir walau labanya terbesar', () => {
    const rows = profitByBrand([
      taken('a', 'Asus', { finalCost: 500000 }),
      taken('b', '', { finalCost: 2000000 }),
      taken('c', undefined, { finalCost: 100000 }),
      taken('d', 'Lenovo', { finalCost: 700000 }),
    ]);
    expect(rows.map((r) => r.brand)).toEqual(['Lenovo', 'Asus', '']);
    expect(rows[2]).toMatchObject({ count: 2, revenue: 2100000 });
  });

  it('urut laba terbesar, laba sama menurut nama', () => {
    const rows = profitByBrand([
      taken('a', 'Lenovo', { finalCost: 500000 }),
      taken('b', 'Asus', { finalCost: 500000 }),
      taken('c', 'Samsung', { finalCost: 900000 }),
    ]);
    expect(rows.map((r) => r.brand)).toEqual(['Samsung', 'Asus', 'Lenovo']);
  });

  it('tiket batal menahan DP masuk omzet merek tanpa menambah unit; yang belum diambil tak masuk', () => {
    const rows = profitByBrand([
      batal('b1', 'Canon', { category: 'Printer' }),
      taken('a', 'Canon', { category: 'Printer', finalCost: 250000 }),
      taken('n', 'Belum', { pickedUp: false, finalCost: 888000 }),
      taken('p', 'Proses', { status: 'pengerjaan', finalCost: 999000 }),
    ]);
    expect(rows).toEqual([{ brand: 'Canon', count: 1, revenue: 300000, profit: 300000 }]);
  });

  it('kembaran uji-0125.sql: skenario Desember yang sama menghasilkan urutan dan jumlah yang sama dengan fungsi database', () => {
    const modal = (n: number) => [part({ qty: 1, costPrice: n })];
    const set = [
      taken('01', 'Samsung', { category: 'HP', finalCost: 450000, discount: 25000, spareparts: modal(100000) }),
      taken('02', 'samsung', { category: 'HP', finalCost: 300000, spareparts: modal(50000) }),
      taken('03', '  Samsung ', { category: 'HP', status: 'lunas', finalCost: 200000 }),
      taken('04', 'Asus', { category: 'Laptop', finalCost: 500000 }),
      taken('05', 'Lenovo', { category: 'Laptop', finalCost: 700000, spareparts: modal(200000) }),
      taken('06', '', { category: 'Printer', finalCost: 2000000, spareparts: modal(100000) }),
      batal('07', 'Canon', { category: 'Printer' }),
      taken('08', 'Acer', { category: 'Elektronik' }),
      taken('09', 'ACER', { category: 'Elektronik' }),
      taken('11', 'Belum', { category: 'HP', pickedUp: false, finalCost: 888000 }),
      taken('13', 'Xiaomi', { category: '', finalCost: 120000, spareparts: modal(20000) }),
      taken('14', 'Western  Digital', { category: 'Laptop', finalCost: 60000 }),
      taken('15', 'western digital', { category: 'Elektronik', finalCost: 40000 }),
    ];
    const rows = profitByBrand(set);
    expect(rows.map((r) => r.brand || '(kosong)').join(',')).toBe('Samsung,Asus,Lenovo,ACER,Western Digital,Xiaomi,Canon,(kosong)');
    expect(rows.find((r) => r.brand === 'Samsung')).toEqual({ brand: 'Samsung', count: 3, revenue: 925000, profit: 775000 });
    expect(rows.find((r) => r.brand === 'Canon')).toEqual({ brand: 'Canon', count: 0, revenue: 50000, profit: 50000 });
    const total = rows.reduce((t, r) => ({ n: t.n + r.count, rev: t.rev + r.revenue, laba: t.laba + r.profit }), { n: 0, rev: 0, laba: 0 });
    expect(total).toEqual({ n: 11, rev: 4595000, laba: 4125000 });
    expect(profitByBrand(set, 'Laptop').map((r) => r.brand)).toEqual(['Asus', 'Lenovo', 'Western Digital']);
    expect(profitByBrand(set, 'Printer').map((r) => r.brand || '(kosong)')).toEqual(['Canon', '(kosong)']);
  });

  it('jumlah semua merek sama dengan jumlah kartu kategori; satu jenis sama dengan baris jenis itu', () => {
    const set = [
      taken('a', 'Samsung', { category: 'HP', finalCost: 450000, spareparts: [part({ qty: 1, costPrice: 100000 })] }),
      taken('b', 'samsung', { category: 'HP', finalCost: 300000 }),
      taken('c', 'Asus', { category: 'Laptop', finalCost: 500000 }),
      taken('d', '', { category: 'Printer', finalCost: 2000000 }),
      batal('e', 'Canon', { category: 'Printer' }),
      taken('f', 'Xiaomi', { category: '', finalCost: 120000 }),
    ];
    const sum = (rows: { count: number; revenue: number; profit: number }[]) =>
      rows.reduce((t, r) => ({ count: t.count + r.count, revenue: t.revenue + r.revenue, profit: t.profit + r.profit }), {
        count: 0,
        revenue: 0,
        profit: 0,
      });
    expect(sum(profitByBrand(set))).toEqual(sum(profitByDeviceCategory(set)));
    for (const c of profitByDeviceCategory(set)) {
      expect(sum(profitByBrand(set, c.category))).toEqual({ count: c.count, revenue: c.revenue, profit: c.profit });
    }
    expect(profitByBrand(set, 'Lainnya').map((r) => r.brand)).toEqual(['Xiaomi']);
    expect(profitByBrand(set, 'TidakAda')).toEqual([]);
  });
});

describe('sparepartUsage', () => {
  it('aggregates qty and cost per part name', () => {
    const result = sparepartUsage([
      svc({ spareparts: [part({ name: 'LCD', qty: 2, costPrice: 50000 })] }),
      svc({
        id: 's2',
        spareparts: [
          part({ name: 'LCD', qty: 1, costPrice: 50000 }),
          part({ name: 'Baterai', qty: 4, costPrice: 30000 }),
        ],
      }),
    ]);
    expect(result[0]).toMatchObject({ name: 'Baterai', qty: 4 });
    expect(result.find((r) => r.name === 'LCD')).toMatchObject({ qty: 3, cost: 150000 });
  });
});

describe('restockSuggestions', () => {
  it('returns items at or below min stock, neediest first', () => {
    const result = restockSuggestions([
      item({ id: 'a', stock: 5, minStock: 2 }), // ok
      item({ id: 'b', stock: 1, minStock: 2 }),
      item({ id: 'c', stock: 0, minStock: 1 }),
    ]);
    expect(result.map((i) => i.id)).toEqual(['c', 'b']);
  });
});

describe('tiket per tahap menurut tanggal tahap (L-80, P18.39)', () => {
  const h = (status: string, at: string, note = '') => ({ at, status, by: 'e1', byName: 'A', note, internal: false }) as never;
  // Tengah hari WIB (05.00 UTC), jauh dari pergantian hari.
  const noon = (d: string) => `${d}T05:00:00.000Z`;

  it('tiket masuk 29 Okt dan selesai 3 Nov: Masuk di Oktober, Selesai di November', () => {
    const t = svc({ id: 'x', status: 'selesai', createdAt: noon('2026-10-29'), completedAt: noon('2026-11-03') });
    expect(stageCounts([t], '2026-10-01', '2026-10-31')).toMatchObject({ masuk: 1, selesai: 0 });
    expect(stageCounts([t], '2026-11-01', '2026-11-30')).toMatchObject({ masuk: 0, selesai: 1 });
  });

  it('diambil menurut tanggal diambil; dibatalkan menurut tanggal batal; dikembalikan menurut tanggal diserahkan', () => {
    const picked = svc({ id: 'a', status: 'selesai', createdAt: noon('2026-11-25'), completedAt: noon('2026-11-28'), pickedUp: true, pickedUpAt: noon('2026-12-03') });
    const cancelled = svc({
      id: 'b',
      status: 'batal',
      createdAt: noon('2026-12-02'),
      pickedUp: true,
      pickedUpAt: noon('2026-12-12'),
      history: [h('batal', noon('2026-12-10'))],
    });
    const nov = stageCounts([picked, cancelled], '2026-11-01', '2026-11-30');
    const dec = stageCounts([picked, cancelled], '2026-12-01', '2026-12-31');
    expect(nov).toEqual({ ...NO_STAGE_COUNTS, masuk: 1, selesai: 1 });
    expect(dec).toEqual({ masuk: 1, selesai: 0, diambil: 1, dibatalkan: 1, dikembalikan: 1 });
    // Tiket batal yang dikembalikan tidak dihitung Diambil.
    expect(stageCounts([cancelled], '2026-12-12', '2026-12-12').diambil).toBe(0);
    expect(stageCounts([cancelled], '2026-12-12', '2026-12-12').dikembalikan).toBe(1);
  });

  it('tanda ambil dibatalkan (pickedUp false) tak dihitung diambil', () => {
    const t = svc({ id: 'c', status: 'selesai', pickedUp: false, pickedUpAt: noon('2026-11-10') });
    expect(stageCounts([t], '2026-11-01', '2026-11-30').diambil).toBe(0);
  });

  it('stageFunnel: selalu lima baris berurutan, nol tetap tampil', () => {
    expect(stageFunnel(NO_STAGE_COUNTS).map((f) => [f.stage, f.label, f.count])).toEqual([
      ['masuk', 'Masuk', 0],
      ['selesai', 'Selesai', 0],
      ['diambil', 'Diambil', 0],
      ['dibatalkan', 'Dibatalkan', 0],
      ['dikembalikan', 'Dikembalikan', 0],
    ]);
  });

  it('pickupDate: pickedUpAt, selain itu entri riwayat penanda ambil, selain itu updatedAt; null bila belum diambil', () => {
    expect(pickupDate(svc({ pickedUp: false }))).toBeNull();
    expect(pickupDate(svc({ pickedUp: true, pickedUpAt: noon('2026-12-03') }))).toBe('2026-12-03');
    expect(
      pickupDate(svc({ pickedUp: true, pickedUpAt: null, history: [h('edit', noon('2026-12-05'), 'Barang diambil pelanggan')], updatedAt: noon('2027-01-09') })),
    ).toBe('2026-12-05');
    expect(pickupDate(svc({ pickedUp: true, pickedUpAt: null, history: [], updatedAt: noon('2026-12-06') }))).toBe('2026-12-06');
  });
});

describe('Laporan menurut tanggal Diambil (L-80, P18.27)', () => {
  it('HP Pak Budi: Selesai 28 Nov, Diambil 3 Des. Tagihan Rp425.000 (450.000 - diskon 25.000), modal 100.000: masuk Desember, bukan November', () => {
    const budi = svc({
      category: 'HP',
      status: 'selesai',
      finalCost: 450000,
      discount: 25000,
      spareparts: [part({ qty: 1, costPrice: 100000 })],
      completedAt: '2026-11-28T08:00:00.000Z',
      pickedUp: true,
      pickedUpAt: '2026-12-03T04:00:00.000Z',
    });
    // Himpunan per periode memakai aturan yang sama dengan hook: tanggal Diambil.
    const inPeriod = (from: string, to: string) =>
      [budi].filter((s) => {
        const d = pickupDate(s);
        return d !== null && d >= from && d <= to;
      });
    expect(profitByDeviceCategory(inPeriod('2026-11-01', '2026-11-30'))).toEqual([]);
    expect(profitByDeviceCategory(inPeriod('2026-12-01', '2026-12-31'))).toEqual([
      { category: 'HP', count: 1, revenue: 425000, profit: 325000 },
    ]);
  });
});

describe('completionDate / avgTurnaroundDays', () => {
  const withHistory = svc({
    createdAt: '2026-06-01T00:00:00.000Z',
    history: [
      {
        at: '2026-06-05T10:00:00.000Z',
        status: 'selesai',
        by: 'e1',
        byName: 'A',
        note: '',
        internal: false,
      },
    ],
  });
  it('reads completion date from history', () => {
    expect(completionDate(withHistory)).toBe('2026-06-05');
  });
  it('prefers the completedAt column over history (0080)', () => {
    // Laporan tidak lagi memuat `history`; baris cloud hanya membawa kolom ini.
    expect(completionDate(svc({ completedAt: '2026-06-07T10:00:00.000Z' }))).toBe('2026-06-07');
  });
  it('falls back to history when the column is absent', () => {
    // Adapter lokal/demo menyimpan objek utuh dan tak punya kolom itu.
    expect(completionDate(withHistory)).toBe('2026-06-05');
    expect(completionDate(svc({}))).toBeNull();
  });
  it('column wins when both exist, so a reopened ticket keeps its first date', () => {
    const both = svc({
      completedAt: '2026-06-05T10:00:00.000Z',
      history: [
        {
          at: '2026-06-20T10:00:00.000Z',
          status: 'selesai',
          by: 'e1',
          byName: 'A',
          note: '',
          internal: false,
        },
      ],
    });
    expect(completionDate(both)).toBe('2026-06-05');
  });
  it('averages intake→completion spans', () => {
    const other = svc({
      id: 's2',
      createdAt: '2026-06-01T00:00:00.000Z',
      history: [
        {
          at: '2026-06-03T00:00:00.000Z',
          status: 'selesai',
          by: 'e',
          byName: 'A',
          note: '',
          internal: false,
        },
      ],
    });
    expect(avgTurnaroundDays([withHistory, other])).toBe(3); // (4 + 2) / 2
  });
  it('returns 0 when nothing completed', () => {
    expect(avgTurnaroundDays([svc({ history: [] })])).toBe(0);
  });
});

describe('ratioDelta', () => {
  it('computes growth fraction', () => {
    expect(ratioDelta(150, 100)).toBeCloseTo(0.5);
    expect(ratioDelta(50, 100)).toBeCloseTo(-0.5);
  });
  it('guards divide-by-zero', () => {
    expect(ratioDelta(0, 0)).toBe(0);
  });

  it('mengembalikan null saat tidak ada dasar pembanding', () => {
    // Dulu ini `1`, yang tampil sebagai "+100,0%" dan tidak bisa dibedakan
    // dari pertumbuhan dua kali lipat sungguhan. Periode setelah periode mati
    // jadi terbaca seperti kabar baik.
    expect(ratioDelta(100, 0)).toBeNull();
  });

  it('kehancuran ke nol tetap dilaporkan sebagai -100%', () => {
    // Arah sebaliknya HARUS tetap berupa angka: ada dasarnya, dan kabar
    // buruknya justru yang paling perlu terbaca (PRODUCT.md, Prinsip 4).
    expect(ratioDelta(0, 100)).toBeCloseTo(-1);
  });
});

describe('periodComparison', () => {
  it('compares against the preceding equal-length window', () => {
    // Current window 06-08..06-14 (span 6) → previous window 06-01..06-07.
    const incomes = [inc('2026-06-10', 200), inc('2026-06-03', 100)];
    const result = periodComparison(incomes, [], '2026-06-08', '2026-06-14');
    expect(result.current.income).toBe(200);
    expect(result.previous.income).toBe(100);
    expect(result.incomeDelta).toBeCloseTo(1); // 100 → 200 = +100%
  });

  it('mengaku tidak punya dasar saat periode lalu kosong', () => {
    // Regresi yang ditemukan saat kritik: pemanggil hanya mengambil periode
    // terpilih, jadi `previous` selalu nol dan chip di layar cuma bisa 0%
    // atau +100%. Fungsinya benar; yang salah adalah datanya tidak diberikan.
    const result = periodComparison(
      [inc('2026-06-10', 200)],
      [],
      '2026-06-08',
      '2026-06-14',
    );
    expect(result.previous.income).toBe(0);
    expect(result.incomeDelta).toBeNull();
  });

  it('menghitung jendela pembanding yang sama panjang', () => {
    expect(previousWindow('2026-06-08', '2026-06-14')).toEqual(['2026-06-01', '2026-06-07']);
  });

  it('memakai jendela pembanding yang diberikan', () => {
    const result = periodComparison(
      [inc('2026-11-05', 300), inc('2026-10-05', 100), inc('2026-10-25', 999)],
      [],
      '2026-11-01',
      '2026-11-14',
      ['2026-10-01', '2026-10-14'],
    );
    expect(result.previous.income).toBe(100);
    expect(result.incomeDelta).toBeCloseTo(2);
  });
});

describe('comparisonWindows', () => {
  it('bulan berjalan dipotong ke hari ini, dibanding tanggal yang sama bulan lalu', () => {
    // Regresi kritik 14 Nov 2026: 14 hari November dulu dibanding 30 hari Oktober.
    expect(comparisonWindows('2026-11-01', '2026-11-30', '2026-11-14')).toEqual({
      current: ['2026-11-01', '2026-11-14'],
      previous: ['2026-10-01', '2026-10-14'],
      clamped: true,
    });
  });

  it('bulan penuh yang sudah lewat dibanding bulan sebelumnya, dipotong di akhir bulan', () => {
    expect(comparisonWindows('2026-03-01', '2026-03-31', '2026-11-14').previous).toEqual([
      '2026-02-01',
      '2026-02-28',
    ]);
    expect(comparisonWindows('2026-10-01', '2026-10-31', '2026-11-14')).toMatchObject({
      current: ['2026-10-01', '2026-10-31'],
      previous: ['2026-09-01', '2026-09-30'],
      clamped: false,
    });
  });

  it('rentang bebas memakai jendela geser sepanjang bagian yang sudah terjadi', () => {
    expect(comparisonWindows('2026-11-10', '2026-11-20', '2026-11-14')).toEqual({
      current: ['2026-11-10', '2026-11-14'],
      previous: ['2026-11-05', '2026-11-09'],
      clamped: true,
    });
  });

  it('periode yang belum dimulai tidak dipotong', () => {
    expect(comparisonWindows('2026-12-01', '2026-12-31', '2026-11-14').clamped).toBe(false);
  });
});

describe('outletComparison', () => {
  it('groups by outlet and labels null as Tanpa Cabang', () => {
    const result = outletComparison(
      [
        inc('2026-06-01', 100, { outletId: 'A' }),
        inc('2026-06-01', 50, { outletId: null }),
      ],
      [exp('2026-06-01', 20, { outletId: 'A' })],
      [{ id: 'A', name: 'Cabang Pusat' }],
      '2026-06-01',
      '2026-06-30',
    );
    const pusat = result.find((r) => r.outletId === 'A')!;
    expect(pusat).toMatchObject({
      name: 'Cabang Pusat',
      income: 100,
      expense: 20,
      net: 80,
    });
    expect(result.find((r) => r.name === 'Tanpa Cabang')).toMatchObject({ income: 50 });
  });
});

describe('receivablesAging', () => {
  it('lists completed services with outstanding balance, aged', () => {
    const today = new Date('2026-06-20T00:00:00.000Z');
    const result = receivablesAging(
      [
        svc({
          status: 'selesai',
          finalCost: 200000,
          downPayment: 50000,
          history: [
            {
              at: '2026-06-18T00:00:00.000Z',
              status: 'selesai',
              by: 'e',
              byName: 'A',
              note: '',
              internal: false,
            },
          ],
        }),
        svc({ id: 's2', status: 'selesai', finalCost: 100000, downPayment: 100000 }), // paid → excluded
        svc({ id: 's3', status: 'pengerjaan', finalCost: 100000, downPayment: 0 }), // not done → excluded
      ],
      today,
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ outstanding: 150000, bucket: '0-7' });
  });
  it('buckets older debts as 31+', () => {
    const today = new Date('2026-06-20T00:00:00.000Z');
    const result = receivablesAging(
      [
        svc({
          status: 'selesai',
          finalCost: 100000,
          downPayment: 0,
          createdAt: '2026-04-01T00:00:00.000Z',
          history: [],
        }),
      ],
      today,
    );
    expect(result[0].bucket).toBe('31+');
  });
});

describe('capital flows are excluded from every reporting aggregate', () => {
  const modal = inc('2026-06-10', 13500000, { category: 'Modal' });
  const prive = exp('2026-06-10', 9000000, { category: 'Prive' });

  it('trendSeries: owner money never enters the trend', () => {
    const clean = trendSeries(
      [inc('2026-06-10', 100)],
      [exp('2026-06-10', 40)],
      '2026-06-01',
      '2026-06-30',
    );
    const withCapital = trendSeries(
      [inc('2026-06-10', 100), modal],
      [exp('2026-06-10', 40), prive],
      '2026-06-01',
      '2026-06-30',
    );
    expect(withCapital).toEqual(clean);
  });

  it('periodComparison: deltas unaffected by an injection', () => {
    const clean = periodComparison(
      [inc('2026-06-10', 200)],
      [],
      '2026-06-08',
      '2026-06-14',
    );
    const withCapital = periodComparison(
      [inc('2026-06-10', 200), modal],
      [],
      '2026-06-08',
      '2026-06-14',
    );
    expect(withCapital).toEqual(clean);
  });

  it('outletComparison: injection into a branch does not inflate its net', () => {
    const result = outletComparison(
      [
        inc('2026-06-01', 100, { outletId: 'A' }),
        inc('2026-06-01', 13500000, { outletId: 'A', category: 'Modal' }),
      ],
      [exp('2026-06-01', 20, { outletId: 'A' })],
      [{ id: 'A', name: 'Cabang Pusat' }],
      '2026-06-01',
      '2026-06-30',
    );
    expect(result.find((r) => r.outletId === 'A')).toMatchObject({
      income: 100,
      expense: 20,
      net: 80,
    });
  });

  // Daftar transaksi mentah HARUS tetap menampilkannya — itu bukan ringkasan
  // laba, dan menyembunyikannya bikin saldo tak ada penjelasnya.
  it('transactionRows: still lists capital rows', () => {
    const rows = transactionRows([inc('2026-06-10', 100), modal], [prive]);
    expect(rows).toHaveLength(3);
    expect(rows.some((r) => r.category === 'Modal')).toBe(true);
    expect(rows.some((r) => r.category === 'Prive')).toBe(true);
  });
});

describe('sparepartUsage — hanya yang benar-benar terpakai', () => {
  it('mengabaikan baris stok yang belum dipotong; baris stok yang terpakai tetap dihitung', () => {
    const result = sparepartUsage([
      svc({
        spareparts: [
          part({ name: 'LCD', qty: 2, costPrice: 50000 }),
          part({ name: 'Baterai', qty: 5, costPrice: 30000, deducted: false }),
        ],
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: 'LCD', qty: 2, cost: 100000 });
    expect(result[0].outside).toBeUndefined();
  });
});

describe('sparepartUsage: pembelian luar per jenis part (L-102)', () => {
  const luar = (over: Record<string, unknown>) =>
    part({ itemId: null, kind: 'manual', deducted: false, qty: 1, ...over } as Parameters<typeof part>[0]);

  it('contoh Pemilik: LCD stok 2x, pembelian luar jenis LCD 3x, pembelian luar tanpa jenis 1x', () => {
    const result = sparepartUsage([
      svc({ spareparts: [part({ name: 'LCD Samsung A52', qty: 2, costPrice: 300000 })] }),
      svc({ id: 'a', spareparts: [luar({ name: 'Beli LCD di toko sebelah', partType: 'LCD', costPrice: 450000 })] }),
      svc({ id: 'b', spareparts: [luar({ name: 'LCD', partType: 'LCD', costPrice: 450000 })] }),
      svc({ id: 'c', spareparts: [luar({ name: 'Beli LCD lagi', partType: 'LCD', costPrice: 450000 })] }),
      svc({ id: 'd', spareparts: [luar({ name: 'Beli kabel flexi', costPrice: 35000 })] }),
    ]);
    expect(result).toHaveLength(3);
    expect(result.find((r) => r.name === 'LCD Samsung A52')).toMatchObject({ qty: 2, cost: 600000 });
    expect(result.find((r) => r.outside && r.name === 'LCD')).toMatchObject({ qty: 3, cost: 1350000 });
    expect(result.find((r) => r.outside && r.name === '')).toMatchObject({ qty: 1, cost: 35000 });
  });

  it('"Beli LCD" dan "LCD" dengan jenis sama menjadi satu baris, ejaan terbanyak menang', () => {
    const result = sparepartUsage([
      svc({
        spareparts: [
          luar({ name: 'Beli LCD', partType: 'lcd', costPrice: 100 }),
          luar({ name: 'LCD', partType: 'LCD', costPrice: 100 }),
          luar({ name: 'LCD lagi', partType: ' LCD ', costPrice: 100 }),
        ],
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: 'LCD', qty: 3, cost: 300, outside: true });
  });

  it('pembelian luar tidak bergabung dengan part stok bernama sama', () => {
    const result = sparepartUsage([
      svc({ spareparts: [part({ name: 'LCD', qty: 1, costPrice: 200 }), luar({ name: 'Beli LCD', partType: 'LCD', costPrice: 100 })] }),
    ]);
    expect(result).toHaveLength(2);
    expect(result.find((r) => !r.outside)).toMatchObject({ name: 'LCD', qty: 1, cost: 200 });
    expect(result.find((r) => r.outside)).toMatchObject({ name: 'LCD', qty: 1, cost: 100 });
  });

  it('tiket Dibatalkan ikut dihitung (P49.4): uangnya sudah keluar', () => {
    const result = sparepartUsage([
      svc({ status: 'batal', spareparts: [luar({ name: 'Beli LCD', partType: 'LCD', costPrice: 450000 })] }),
    ]);
    expect(result).toEqual([{ name: 'LCD', qty: 1, cost: 450000, outside: true }]);
  });

  it('label baris: "LCD · pembelian luar" dan "Belum digolongkan · pembelian luar"', () => {
    expect(partUsageLabel({ name: 'LCD', qty: 3, cost: 1, outside: true }, 'pembelian luar', 'Belum digolongkan')).toBe(
      'LCD · pembelian luar',
    );
    expect(partUsageLabel({ name: '', qty: 1, cost: 1, outside: true }, 'pembelian luar', 'Belum digolongkan')).toBe(
      'Belum digolongkan · pembelian luar',
    );
    expect(partUsageLabel({ name: 'LCD Samsung A52', qty: 2, cost: 1 }, 'pembelian luar', 'Belum digolongkan')).toBe(
      'LCD Samsung A52',
    );
    expect(partUsageKey({ name: 'LCD', outside: true })).not.toBe(partUsageKey({ name: 'LCD' }));
  });
});

describe('agingFromRows', () => {
  it('menghitung umur dari tanggal selesai dan mengelompokkannya, tertua dulu', () => {
    const rows = [
      { serviceId: 'a', serviceNo: 'FM-1', customerName: 'Andi', outstanding: 50000, since: '2026-06-20' },
      { serviceId: 'b', serviceNo: 'FM-2', customerName: 'Budi', outstanding: 10000, since: '2026-05-01' },
    ];
    const out = agingFromRows(rows, new Date('2026-06-25T00:00:00'));
    expect(out.map((r) => r.serviceNo)).toEqual(['FM-2', 'FM-1']);
    expect(out[0].bucket).toBe('31+');
    expect(out[1]).toMatchObject({ ageDays: 5, bucket: '0-7' });
  });
});

describe('serviceQuality', () => {
  const at = (d: string) => `${d}T05:00:00.000Z`;
  const intake = [
    svc({ id: 'a', status: 'lunas', createdAt: at('2026-11-02') }),
    svc({ id: 'b', status: 'batal', createdAt: at('2026-11-03') }),
    svc({ id: 'c', status: 'pengerjaan', createdAt: at('2026-11-04') }),
    svc({ id: 'k', status: 'diterima', createdAt: at('2026-11-05'), warrantyClaimOf: 'old' }),
  ];
  const done = [
    svc({ id: 'a', status: 'lunas', createdAt: at('2026-11-02'), completedAt: at('2026-11-03'), estimateCost: 100, finalCost: 105 }),
    svc({ id: 'd', status: 'selesai', createdAt: at('2026-10-20'), completedAt: at('2026-11-05'), estimateCost: 100, finalCost: 150 }),
    svc({ id: 'e', status: 'lunas', createdAt: at('2026-11-06'), completedAt: at('2026-11-08'), estimateCost: 0 }),
    svc({ id: 'k2', status: 'selesai', createdAt: at('2026-11-01'), completedAt: at('2026-11-30'), warrantyClaimOf: 'x' }),
  ];

  it('batal & klaim dari tiket masuk; kecepatan & estimasi dari unit selesai, tanpa klaim', () => {
    expect(serviceQuality(intake, done)).toEqual({
      intake: 3,
      cancelled: 1,
      claims: 1,
      done: 3,
      // 1, 16, 2 hari → median 2 (bukan rata-rata 6,3: satu unit tunggu part tak menyeret semuanya).
      medianDays: 2,
      estimated: 2,
      overEstimate: 1, // 105 masih dalam toleransi 10%, 150 tidak
    });
  });

  it('tanpa unit selesai, median null — bukan 0 hari yang dikarang', () => {
    expect(serviceQuality([], []).medianDays).toBeNull();
  });
});

describe('technicianProfit', () => {
  const at = (d: string) => `${d}T05:00:00.000Z`;
  it('diurutkan menurut laba, bukan omzet; klaim dan unit yang belum diambil tidak dihitung', () => {
    const rows = technicianProfit([
      // Andi: omzet besar dari LCD mahal, laba tipis.
      svc({ id: '1', technicianName: 'Andi', pickedUp: true, finalCost: 2_000_000, spareparts: [part({ costPrice: 1_800_000 })], createdAt: at('2026-11-01'), completedAt: at('2026-11-04') }),
      // Rina: dua jasa bersih.
      svc({ id: '2', technicianName: 'Rina', pickedUp: true, finalCost: 300_000, createdAt: at('2026-11-01'), completedAt: at('2026-11-02') }),
      svc({ id: '3', technicianName: 'Rina', pickedUp: true, finalCost: 250_000, createdAt: at('2026-11-03'), completedAt: at('2026-11-03') }),
      svc({ id: '4', technicianName: 'Rina', pickedUp: true, finalCost: 999_000, warrantyClaimOf: '2' }),
      // Selesai tetapi belum diambil: belum masuk kinerja (L-80, P18.39).
      svc({ id: '5', technicianName: 'Rina', finalCost: 777_000 }),
    ]);
    expect(rows.map((r) => [r.name, r.units, r.revenue, r.profit])).toEqual([
      ['Rina', 2, 550_000, 550_000],
      ['Andi', 1, 2_000_000, 200_000],
    ]);
    expect(rows[0].medianDays).toBe(0.5);
  });
});

describe('awaitingPickup', () => {
  it('unit selesai/lunas/batal yang belum diambil, tertua dulu, umur dari tanggal selesai', () => {
    const today = new Date(2026, 10, 14, 12);
    const rows = awaitingPickup(
      [
        svc({ id: 'a', serviceNo: 'FM-1', status: 'selesai', completedAt: '2026-11-10T05:00:00.000Z' }),
        svc({ id: 'b', serviceNo: 'FM-2', status: 'lunas', completedAt: '2026-10-01T05:00:00.000Z' }),
        svc({ id: 'c', serviceNo: 'FM-3', status: 'lunas', pickedUp: true, completedAt: '2026-10-01T05:00:00.000Z' }),
        svc({ id: 'd', serviceNo: 'FM-4', status: 'pengerjaan' }),
        // Batal tanpa riwayat (daftar cloud): umur dari updatedAt.
        svc({ id: 'e', serviceNo: 'FM-5', status: 'batal', updatedAt: '2026-11-04T05:00:00.000Z' }),
      ],
      today,
    );
    expect(rows.map((r) => [r.serviceNo, r.ageDays, r.bucket])).toEqual([
      ['FM-2', 44, '31+'],
      ['FM-5', 10, '8-30'],
      ['FM-1', 4, '0-7'],
    ]);
  });
});

describe('salesBreakdown', () => {
  const line = (itemId: string, qty: number, sellPrice: number, costPrice: number) => ({
    itemId,
    name: itemId.toUpperCase(),
    qty,
    sellPrice,
    costPrice,
  });
  const sales = [
    // Struk berdiskon 10%: 1.000.000 → 900.000.
    { date: '2026-11-02', subtotal: 1_000_000, total: 900_000, voided: false, lines: [line('lcd', 1, 800_000, 600_000), line('kabel', 2, 100_000, 30_000)] },
    { date: '2026-11-03', subtotal: 100_000, total: 100_000, voided: false, lines: [line('kabel', 1, 100_000, 30_000)] },
    { date: '2026-11-04', subtotal: 500_000, total: 500_000, voided: true, lines: [line('lcd', 1, 500_000, 400_000)] },
    { date: '2026-10-30', subtotal: 999_000, total: 999_000, voided: false, lines: [line('lcd', 1, 999_000, 1)] },
  ];

  it('diskon dibagi ke baris, jadi omzet per barang = total struk', () => {
    const r = salesBreakdown(sales, '2026-11-01', '2026-11-30');
    expect(r).toMatchObject({ count: 2, revenue: 1_000_000, cost: 690_000, discount: 100_000, subtotal: 1_100_000, voidCount: 1, voidValue: 500_000 });
    const sum = r.products.reduce((a, p) => a + p.revenue, 0);
    expect(sum).toBeCloseTo(r.revenue);
    expect(r.products.reduce((a, p) => a + p.profit, 0)).toBeCloseTo(r.revenue - r.cost);
    // Kabel: 2 × 100rb × 0,9 + 100rb = 280rb omzet, modal 90rb → laba 190rb, di atas LCD (720rb − 600rb = 120rb).
    expect(r.products.map((p) => [p.key, p.qty, Math.round(p.revenue), Math.round(p.profit)])).toEqual([
      ['kabel', 3, 280_000, 190_000],
      ['lcd', 1, 720_000, 120_000],
    ]);
  });
});

describe('periodPreset', () => {
  it('hari ini, 7 hari, bulan ini, bulan lalu, tahun ini', () => {
    expect(periodPreset('today', '2026-11-14')).toEqual(['2026-11-14', '2026-11-14']);
    expect(periodPreset('7d', '2026-11-14')).toEqual(['2026-11-08', '2026-11-14']);
    expect(periodPreset('month', '2026-11-14')).toEqual(['2026-11-01', '2026-11-30']);
    expect(periodPreset('lastMonth', '2026-11-14')).toEqual(['2026-10-01', '2026-10-31']);
    expect(periodPreset('year', '2026-11-14')).toEqual(['2026-01-01', '2026-12-31']);
  });
  it('bulan lalu dari Januari jatuh ke Desember tahun sebelumnya', () => {
    expect(periodPreset('lastMonth', '2027-01-05')).toEqual(['2026-12-01', '2026-12-31']);
  });
});

describe('customerStats', () => {
  it('baru vs kembali dari data pelanggan; belanja = servis selesai + kasir; pembeli umum terpisah', () => {
    const r = customerStats(
      [{ customerId: 'a', customerName: 'Ana' }, { customerId: 'b', customerName: 'Budi' }],
      [
        { customerId: 'a', customerName: 'Ana', finalCost: 500_000, warrantyClaimOf: null },
        { customerId: 'c', customerName: 'Citra', finalCost: 300_000, warrantyClaimOf: null },
        { customerId: 'a', customerName: 'Ana', finalCost: 999_000, warrantyClaimOf: 'x' },
      ],
      [
        { date: '2026-11-03', total: 200_000, voided: false, customerId: 'b', customerName: 'Budi' },
        { date: '2026-11-03', total: 50_000, voided: false, customerId: null },
        { date: '2026-11-04', total: 70_000, voided: true, customerId: 'b', customerName: 'Budi' },
        { date: '2026-10-04', total: 70_000, voided: false, customerId: 'a', customerName: 'Ana' },
      ],
      new Set(['b']),
      '2026-11-01',
      '2026-11-30',
    );
    expect(r).toMatchObject({ active: 3, fresh: 1, returning: 2, walkIn: 1, spendTotal: 1_000_000 });
    expect(r.top.map((c) => [c.name, c.visits, c.spend])).toEqual([
      ['Ana', 1, 500_000],
      ['Citra', 0, 300_000],
      ['Budi', 2, 200_000],
    ]);
  });
});

describe('stockValue', () => {
  it('modal di rak, nilai jual, dan barang yang tak terjual/terpakai di periode', () => {
    const r = stockValue(
      [
        { id: 'lcd', name: 'LCD', stock: 2, costPrice: 500_000, sellPrice: 800_000 },
        { id: 'bat', name: 'Baterai', stock: 5, costPrice: 100_000, sellPrice: 180_000 },
        { id: 'kbl', name: 'Kabel', stock: 10, costPrice: 10_000, sellPrice: 25_000 },
        { id: 'hab', name: 'Habis', stock: 0, costPrice: 99_000, sellPrice: 1 },
      ],
      [{ date: '2026-11-02', voided: false, lines: [{ itemId: 'kbl', name: 'Kabel', qty: 1, sellPrice: 25_000, costPrice: 10_000 }] }],
      [{ spareparts: [{ itemId: 'bat', name: 'Baterai', qty: 1, costPrice: 100_000, sellPrice: 180_000, deducted: true }] }],
      '2026-11-01',
      '2026-11-30',
    );
    expect(r).toMatchObject({ cost: 1_600_000, retail: 2_750_000, items: 4, idleCount: 1, idleValue: 1_000_000 });
    expect(r.idle.map((i) => i.id)).toEqual(['lcd']);
  });
});

describe('monthTargetPace', () => {
  it('hanya untuk tepat satu bulan kalender', () => {
    expect(monthTargetPace('2026-11-01', '2026-11-30', '2026-11-15')).toBeCloseTo(0.5);
    expect(monthTargetPace('2026-10-01', '2026-10-31', '2026-11-15')).toBe(1);
    expect(monthTargetPace('2026-12-01', '2026-12-31', '2026-11-15')).toBe(0);
    expect(monthTargetPace('2026-11-08', '2026-11-14', '2026-11-15')).toBeNull();
    expect(monthTargetPace('2026-01-01', '2026-12-31', '2026-11-15')).toBeNull();
  });
});

describe('laporan dengan diskon servis (L-74)', () => {
  it('pendapatan dan laba per kategori memakai tagihan setelah diskon', () => {
    const rows = profitByDeviceCategory([
      svc({ id: 'a', status: 'lunas', category: 'HP', finalCost: 450000, discount: 25000, pickedUp: true }),
      svc({ id: 'b', status: 'selesai', category: 'HP', finalCost: 100000, pickedUp: true }),
    ]);
    expect(rows).toEqual([{ category: 'HP', count: 2, revenue: 525000, profit: 525000 }]);
  });

  it('piutang: sisa = biaya final - diskon - DP (Rp450.000 - 25.000 - 100.000 = 325.000)', () => {
    const aging = receivablesAging(
      [svc({ status: 'selesai', finalCost: 450000, downPayment: 100000, discount: 25000, completedAt: '2026-06-01T00:00:00.000Z' })],
      new Date('2026-06-02T00:00:00.000Z'),
    );
    expect(aging.map((r) => r.outstanding)).toEqual([325000]);
  });

  it('piutang: diskon yang menutup seluruh sisa tak lagi tercatat sebagai piutang', () => {
    const aging = receivablesAging(
      [svc({ status: 'selesai', finalCost: 450000, downPayment: 100000, discount: 350000 })],
      new Date('2026-06-02T00:00:00.000Z'),
    );
    expect(aging).toEqual([]);
  });

  it('laba dan pendapatan teknisi serta belanja pelanggan memakai tagihan setelah diskon', () => {
    const done = [svc({ status: 'lunas', finalCost: 450000, discount: 25000, technicianName: 'Andi', pickedUp: true })];
    expect(technicianProfit(done)[0]).toMatchObject({ revenue: 425000, profit: 425000 });
    expect(customerStats([], done, [], new Set(), '2026-06-01', '2026-06-30').top[0]?.spend).toBe(425000);
  });
});

describe('zeroCostItems (L-106, PRD F-12.8)', () => {
  const stock = (id: string, name: string, costPrice: number) => ({ id, name, costPrice });
  const line = (itemId: string, name: string, costPrice: number, qty = 1) => ({
    itemId,
    name,
    qty,
    sellPrice: 100000,
    costPrice,
  });
  const sale = (id: string, lines: ReturnType<typeof line>[], voided = false) =>
    ({ id, lines, voided }) as Sale;
  const outside = (name: string) => part({ itemId: null, name, kind: 'manual', costPrice: 0 });
  const used = (id: string, name: string, costPrice: number, qty = 1) =>
    part({ itemId: id, name, kind: 'inventory', costPrice, qty });

  // Hitungan tangan: Kabel flexi A12 di 2 tiket (T1, T2, satu tiket dengan dua barisnya) + 2 penjualan,
  // LCD A12 di 2 tiket, "LCD luar" di 2 tiket (huruf besar dan spasi berbeda), Charger 65W dan
  // Casing hanya di penjualan; SSD bermodal dan baris qty 0 tidak terhitung, penjualan batal dilewati.
  const inventory = [
    stock('k1', 'Kabel flexi A12', 0),
    stock('l1', 'LCD A12', 0),
    stock('c1', 'Charger 65W', 40000),
    stock('s1', 'SSD 512GB', 850000),
  ];
  const services = [
    svc({ id: 'T1', spareparts: [used('k1', 'Kabel flexi A12', 0), used('l1', 'LCD A12', 0)] }),
    svc({ id: 'T2', spareparts: [used('k1', 'Kabel flexi A12', 0), used('k1', 'Kabel flexi A12', 0, 2)] }),
    svc({ id: 'T3', spareparts: [used('l1', 'LCD A12', 0)] }),
    svc({ id: 'T4', spareparts: [outside('LCD luar')] }),
    svc({ id: 'T5', spareparts: [outside('lcd  luar')] }),
    svc({ id: 'T6', spareparts: [used('s1', 'SSD 512GB', 850000)] }),
    svc({ id: 'T7', spareparts: [used('k1', 'Kabel flexi A12', 0, 0)] }),
  ];
  const sales = [
    sale('S1', [line('k1', 'Kabel flexi A12', 0), line('c1', 'Charger 65W', 0)]),
    sale('S2', [line('k1', 'Kabel flexi A12', 0)]),
    sale('S3', [line('l1', 'LCD A12', 0)], true),
    sale('S4', [line('x9', 'Casing', 0)]),
  ];

  it('cocok dengan hitungan tangan: jumlah tiket, jumlah penjualan, dan barangnya', () => {
    expect(zeroCostItems(services, sales, inventory)).toEqual({
      tickets: 5,
      sales: 3,
      items: [
        { key: 'k1', name: 'Kabel flexi A12', tickets: 2, sales: 2, kind: 'open' },
        { key: 'l1', name: 'LCD A12', tickets: 2, sales: 0, kind: 'open' },
        { key: 'luar:lcd luar', name: 'LCD luar', tickets: 2, sales: 0, kind: 'external' },
        { key: 'x9', name: 'Casing', tickets: 0, sales: 1, kind: 'removed' },
        { key: 'c1', name: 'Charger 65W', tickets: 0, sales: 1, kind: 'filled' },
      ],
    });
  });

  it('tanpa baris bermodal Rp 0: kosong, jadi kartu tidak tampil', () => {
    const r = zeroCostItems([services[5]!], [sale('S9', [line('s1', 'SSD 512GB', 850000)])], inventory);
    expect(r).toEqual({ tickets: 0, sales: 0, items: [] });
  });

  it('membaca modal yang tersimpan di baris, bukan modal barang sekarang', () => {
    // Barang sudah diisi modalnya (50.000), tetapi baris lama tersimpan Rp 0: tetap terhitung.
    const filled = zeroCostItems([svc({ id: 'A', spareparts: [used('c1', 'Charger 65W', 0)] })], [], inventory);
    expect(filled.items).toEqual([{ key: 'c1', name: 'Charger 65W', tickets: 1, sales: 0, kind: 'filled' }]);
    // Modal barang sekarang Rp 0, tetapi baris tersimpan 40.000: laba lama benar, tidak terhitung.
    const saved = zeroCostItems([svc({ id: 'B', spareparts: [used('k1', 'Kabel flexi A12', 40000)] })], [], inventory);
    expect(saved).toEqual({ tickets: 0, sales: 0, items: [] });
  });

  it('nama barang stok mengikuti nama sekarang; pembelian luar memakai ejaan terkecil menurut kode', () => {
    const renamed = [stock('k1', 'Kabel flexi A12 baru', 0)];
    const r = zeroCostItems([svc({ id: 'A', spareparts: [used('k1', 'Kabel lama', 0), outside('lcd luar'), outside('LCD luar')] })], [], renamed);
    expect(r.items.map((i) => i.name)).toEqual(['Kabel flexi A12 baru', 'LCD luar']);
  });
});

describe('damageRanking (L-107, PRD F-12.9)', () => {
  const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T05:00:00.000Z`;
  const t = (id: string, damageTypes: string[] | undefined, over: Partial<Service> = {}) =>
    svc({ id, damageTypes, createdAt: at(1), ...over });

  // Hitungan tangan: LCD pecah di a, b, c, d, e (5 tiket; a, b, e selesai) dan Baterai di e saja.
  // Rata-rata LCD = (500000 + 460000 + 100000) / 3 = 353333, median hari [2, 4, 1] = 2.
  const services = [
    t('a', ['LCD pecah'], { status: 'selesai', finalCost: 500000, createdAt: at(1), completedAt: at(3) }),
    t('b', ['LCD pecah'], { status: 'lunas', finalCost: 460000, createdAt: at(2), completedAt: at(6) }),
    t('c', ['LCD pecah'], { status: 'batal', finalCost: 0 }),
    t('d', ['LCD pecah'], { status: 'pengerjaan', finalCost: 0 }),
    t('e', ['LCD pecah', 'Baterai'], { status: 'selesai', finalCost: 100000, createdAt: at(5), completedAt: at(6) }),
    t('f', [], { status: 'selesai', finalCost: 90000 }),
    t('g', ['LCD pecah'], { warrantyClaimOf: 'a', status: 'selesai', finalCost: 777000 }),
  ];

  it('cocok dengan hitungan tangan: jumlah, rata-rata, median, tiket dua jenis di keduanya', () => {
    const r = damageRanking(services);
    expect(r.total).toBe(6);
    expect(r.filled).toBe(5);
    expect(r.rows).toEqual([
      { type: 'LCD pecah', tickets: 5, finished: 3, avgCost: 353333, medianDays: 2 },
      { type: 'Baterai', tickets: 1, finished: 1, avgCost: 100000, medianDays: 1 },
    ]);
  });

  it('tiket Dibatalkan ikut jumlah tetapi tidak rata-rata dan median; klaim garansi tidak ikut sama sekali', () => {
    const lcd = damageRanking(services).rows[0];
    expect(lcd.tickets).toBe(5);
    expect(lcd.finished).toBe(3);
    expect(damageRanking(services).total).toBe(6);
  });

  it('rata-rata memakai biaya setelah diskon, seperti omzet', () => {
    const r = damageRanking([t('a', ['LCD pecah'], { finalCost: 500000, discount: 50000, completedAt: at(2) })]);
    expect(r.rows[0].avgCost).toBe(450000);
  });

  it('ejaan beda huruf dan spasi tepi satu baris, ejaan terbanyak menang; jenis kembar dalam satu tiket sekali', () => {
    const r = damageRanking([
      t('a', ['LCD pecah']),
      t('b', [' lcd pecah ']),
      t('c', ['LCD pecah', 'lcd Pecah']),
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ type: 'LCD pecah', tickets: 3 });
  });

  it('tanpa tiket selesai: rata-rata dan median kosong, bukan nol', () => {
    const r = damageRanking([t('a', ['Mati total'], { status: 'pengerjaan' })]);
    expect(r.rows[0]).toEqual({ type: 'Mati total', tickets: 1, finished: 0, avgCost: null, medianDays: null });
  });

  it('jumlah sama diurutkan menurut nama; tanpa jenis sama sekali tidak ada baris', () => {
    const r = damageRanking([t('a', ['Baterai']), t('b', ['Aplikasi error'])]);
    expect(r.rows.map((x) => x.type)).toEqual(['Aplikasi error', 'Baterai']);
    expect(damageRanking([t('a', undefined), t('b', [])])).toEqual({ total: 2, filled: 0, rows: [] });
    expect(damageRanking([])).toEqual({ total: 0, filled: 0, rows: [] });
  });

  it('chip jenis perangkat: cakupan menyaring baris dan keterangan, jumlah chip memuat tiket tanpa jenis', () => {
    const mixed = [
      t('a', ['LCD pecah'], { category: 'HP' }),
      t('b', ['LCD pecah'], { category: 'HP' }),
      t('c', [], { category: 'HP' }),
      t('d', ['Keyboard'], { category: 'Laptop' }),
      t('e', ['LCD pecah'], { category: 'Laptop', warrantyClaimOf: 'd' }),
    ];
    expect(damageCategories(mixed)).toEqual([
      ['HP', 3],
      ['Laptop', 1],
    ]);
    const laptop = damageRanking(mixed, 'Laptop');
    expect(laptop.total).toBe(1);
    expect(laptop.filled).toBe(1);
    expect(laptop.rows.map((x) => x.type)).toEqual(['Keyboard']);
    expect(damageRanking(mixed, 'HP')).toMatchObject({ total: 3, filled: 2 });
  });
});
