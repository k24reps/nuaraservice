import { describe, it, expect } from 'vitest';
import {
  computeKpis,
  technicianLeaderboard,
  serviceSummary,
  computeAlerts,
  revenueSeries,
  serviceMargin,
  monthPace,
  dailyRevenueTarget,
  targetState,
  alertAges,
  followUpCounts,
  handedUnpaidCount,
} from './dashboard';
import type { Service, Income, Expense, Wallet, InventoryItem, ServiceHistoryEntry } from '@/data/types';

const baseSvc = (over: Partial<Service>): Service => ({
  id: over.id ?? 's1',
  orgId: 'o1',
  outletId: null,
  serviceNo: 'FM-1',
  customerId: 'c1',
  customerName: 'A',
  customerPhone: '08',
  category: 'Laptop',
  device: 'X',
  complaint: '',
  accessories: '',
  status: over.status ?? 'diterima',
  technicianId: null,
  technicianName: over.technicianName ?? '',
  estimateCost: 0,
  finalCost: over.finalCost ?? 0,
  downPayment: 0,
  spareparts: [],
  warrantyServiceUntil: null,
  warrantyPartsUntil: null,
  pickedUp: over.pickedUp ?? false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: [],
  archived: false,
  createdAt: over.createdAt ?? '2026-06-02T08:00:00.000Z',
  updatedAt: '',
  deletedAt: null,
  ...over,
});

const income = (
  date: string,
  amount: number,
  category: Income['category'] = 'Servis',
): Income => ({
  id: 'i' + date + amount,
  orgId: 'o1',
  outletId: null,
  date,
  category,
  amount,
  walletId: 'w1',
  description: '',
  serviceId: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
});
const expense = (
  date: string,
  amount: number,
  category: Expense['category'] = 'Operasional',
): Expense => ({
  id: 'e' + date + amount,
  orgId: 'o1',
  outletId: null,
  date,
  category,
  amount,
  walletId: 'w1',
  description: '',
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
});

/** [from, to) bulan Juni 2026. */
const JUNE = ['2026-06-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z'] as const;
const doneAt = (at: string): ServiceHistoryEntry[] => [
  { at, status: 'selesai', by: '', byName: '', note: '', internal: false },
];

describe('computeKpis', () => {
  it('aggregates revenue, expense, net cash flow, and wallet totals', () => {
    const wallets: Wallet[] = [
      {
        id: 'w1',
        orgId: 'o1',
        outletId: null,
        name: 'Tunai',
        balance: 1000,
        sortOrder: 0,
        createdAt: '',
        updatedAt: '',
        deletedAt: null,
      },
    ];
    const kpis = computeKpis(
      [income('2026-06-02', 500000)],
      [expense('2026-06-02', 200000)],
      wallets,
      '2026-06-01',
      '2026-06-30',
    );
    expect(kpis.revenue).toBe(500000);
    expect(kpis.expense).toBe(200000);
    expect(kpis.netCashFlow).toBe(300000);
    expect(kpis.totalWallet).toBe(1000);
  });

  it('excludes out-of-range income', () => {
    const kpis = computeKpis([income('2026-05-01', 999)], [], [], '2026-06-01', '2026-06-30');
    expect(kpis.revenue).toBe(0);
  });
});

describe('serviceSummary', () => {
  it('"belum selesai" tidak menghitung tiket Selesai, dan tiket arsip tidak dihitung', () => {
    const summary = serviceSummary(
      [
        baseSvc({ id: '1', status: 'pengerjaan' }),
        baseSvc({ id: '2', status: 'selesai' }),
        baseSvc({ id: '3', status: 'lunas', finalCost: 300 }),
        baseSvc({ id: '4', status: 'diterima', createdAt: '2026-05-20T08:00:00.000Z' }),
        baseSvc({ id: '5', status: 'lunas', finalCost: 999, archived: true }),
      ],
      ...JUNE,
    );
    expect(summary).toMatchObject({
      total: 4,
      unfinished: 2,
      inProcess: 1,
      done: 2,
      awaitingPickup: 2,
      confirmation: 0,
      lunasValue: 300,
      unitsIn: 3,
    });
  });
});

describe('serviceSummary: tiket Batal dihitung terpisah (L-73)', () => {
  it('menunggu diambil hanya Selesai dan Lunas; belum dikembalikan hanya Batal yang belum diambil', () => {
    const summary = serviceSummary(
      [
        baseSvc({ id: '1', status: 'selesai' }),
        baseSvc({ id: '2', status: 'lunas' }),
        baseSvc({ id: '3', status: 'lunas', pickedUp: true }),
        baseSvc({ id: '4', status: 'batal' }),
        baseSvc({ id: '5', status: 'batal' }),
        baseSvc({ id: '6', status: 'batal', pickedUp: true }),
        baseSvc({ id: '7', status: 'batal', archived: true }),
        baseSvc({ id: '8', status: 'pengerjaan' }),
      ],
      ...JUNE,
    );
    expect(summary.awaitingPickup).toBe(2);
    expect(summary.cancelledUnreturned).toBe(2);
  });
});

describe('technicianLeaderboard', () => {
  // P30.1, L-83: Beranda memakai aturan Laporan, yaitu unit DIAMBIL dalam periode.
  it('unit yang diambil dalam periode, per teknisi; nilai = biaya final - diskon; tanpa klaim garansi', () => {
    const board = technicianLeaderboard(
      [
        baseSvc({ id: '1', technicianId: 't1', technicianName: 'Budi', status: 'lunas', finalCost: 100, pickedUp: true, pickedUpAt: '2026-06-05T02:00:00.000Z' }),
        // Diambil dengan sisa tagihan: tetap dihitung, nilainya ikut. Nama terbaru dipakai.
        baseSvc({ id: '2', technicianId: 't1', technicianName: 'Budi S.', status: 'selesai', finalCost: 200, discount: 20, pickedUp: true, pickedUpAt: '2026-06-10T02:00:00.000Z' }),
        baseSvc({ id: '3', technicianId: 't2', technicianName: 'Ani', status: 'lunas', finalCost: 50, pickedUp: true, pickedUpAt: '2026-06-03T02:00:00.000Z' }),
        // Selesai bulan ini tetapi belum diambil: belum dihitung.
        baseSvc({ id: '4', technicianId: 't2', technicianName: 'Ani', status: 'lunas', finalCost: 500, history: doneAt('2026-06-08T02:00:00.000Z') }),
        // Selesai Mei, diambil Juni: masuk Juni (HP Pak Budi, L-80).
        baseSvc({ id: '7', technicianId: 't2', technicianName: 'Ani', status: 'lunas', finalCost: 70, history: doneAt('2026-05-28T02:00:00.000Z'), pickedUp: true, pickedUpAt: '2026-06-02T02:00:00.000Z' }),
        // Diambil Mei: di luar periode.
        baseSvc({ id: '8', technicianId: 't2', technicianName: 'Ani', status: 'lunas', finalCost: 900, pickedUp: true, pickedUpAt: '2026-05-30T02:00:00.000Z' }),
        baseSvc({ id: '5', technicianId: 't2', technicianName: 'Ani', status: 'lunas', warrantyClaimOf: '3', pickedUp: true, pickedUpAt: '2026-06-04T02:00:00.000Z' }),
        baseSvc({ id: '6', technicianId: 't2', technicianName: 'Ani', status: 'pengerjaan' }),
      ],
      ...JUNE,
    );
    expect(board).toEqual([
      { key: 't1', name: 'Budi S.', completed: 2, revenue: 280 },
      { key: 't2', name: 'Ani', completed: 2, revenue: 120 },
    ]);
  });
});

describe('computeAlerts', () => {
  it('flags follow-up estimates, stock, and ready units', () => {
    const inv: InventoryItem[] = [
      {
        id: 'a',
        orgId: 'o1',
        outletId: null,
        name: 'X',
        category: '',
        sku: '',
        stock: 0,
        minStock: 2,
        costPrice: 0,
        sellPrice: 0,
        supplierId: null,
        createdAt: '',
        updatedAt: '',
        deletedAt: null,
      },
      {
        id: 'b',
        orgId: 'o1',
        outletId: null,
        name: 'Y',
        category: '',
        sku: '',
        stock: 1,
        minStock: 3,
        costPrice: 0,
        sellPrice: 0,
        supplierId: null,
        createdAt: '',
        updatedAt: '',
        deletedAt: null,
      },
    ];
    const alerts = computeAlerts(
      serviceSummary(
        [
          baseSvc({ id: '1', status: 'konfirmasi' }),
          baseSvc({ id: '2', status: 'selesai' }),
          // Already collected → must NOT count toward "menunggu diambil".
          baseSvc({ id: '3', status: 'lunas', pickedUp: true }),
        ],
        ...JUNE,
      ),
      inv,
      { undecided: 2, rejected: 1 },
    );
    expect(alerts).toEqual([
      expect.objectContaining({
        kind: 'estimate-undecided',
        count: 2,
        href: '/services?status=konfirmasi',
      }),
      expect.objectContaining({
        kind: 'estimate-rejected',
        count: 1,
        href: '/services?status=konfirmasi',
      }),
      expect.objectContaining({
        kind: 'out-of-stock',
        count: 1,
        href: '/pos?stock=out',
      }),
      expect.objectContaining({
        kind: 'low-stock',
        count: 1,
        href: '/pos?stock=low',
      }),
      expect.objectContaining({
        kind: 'awaiting-pickup',
        count: 1,
        href: '/services?pickup=awaiting',
      }),
    ]);
  });

  it('returns no alerts when all clear', () => {
    expect(computeAlerts({ awaitingPickup: 0 }, [])).toHaveLength(0);
    expect(computeAlerts({ awaitingPickup: 0, cancelledUnreturned: 0 }, [])).toHaveLength(0);
  });

  it('kartu "dibatalkan, belum dikembalikan" terpisah dari "menunggu diambil" (L-73)', () => {
    const alerts = computeAlerts({ awaitingPickup: 1, cancelledUnreturned: 2 }, []);
    expect(alerts).toEqual([
      expect.objectContaining({ kind: 'awaiting-pickup', count: 1, href: '/services?pickup=awaiting' }),
      expect.objectContaining({ kind: 'cancelled-unreturned', count: 2, href: '/services?pickup=return' }),
    ]);
    // Hanya tiket Batal: kartu pertama tidak muncul.
    expect(computeAlerts({ awaitingPickup: 0, cancelledUnreturned: 1 }, []).map((a) => a.kind)).toEqual([
      'cancelled-unreturned',
    ]);
    // Server sebelum 0109 tidak mengirim hitungannya: tanpa kartu, bukan galat.
    expect(computeAlerts({ awaitingPickup: 3 }, []).map((a) => a.kind)).toEqual(['awaiting-pickup']);
  });
});

describe('capital flows are never counted as business performance', () => {
  it('computeKpis ignores Modal and Prive', () => {
    const kpis = computeKpis(
      [income('2026-06-02', 500000), income('2026-06-03', 13500000, 'Modal')],
      [expense('2026-06-02', 200000), expense('2026-06-04', 9000000, 'Prive')],
      [],
      '2026-06-01',
      '2026-06-30',
    );
    expect(kpis.revenue).toBe(500000);
    expect(kpis.expense).toBe(200000);
    expect(kpis.netCashFlow).toBe(300000);
  });

  it('revenueSeries ignores Modal', () => {
    const series = revenueSeries(
      [income('2026-06-02', 100), income('2026-06-02', 13500000, 'Modal')],
      7,
      new Date('2026-06-02T12:00:00'),
    );
    expect(series.values[series.values.length - 1]).toBe(100);
  });
});

describe('revenueSeries', () => {
  it('builds a series of the requested length', () => {
    const series = revenueSeries(
      [income('2026-06-02', 100)],
      7,
      new Date('2026-06-02T12:00:00'),
    );
    expect(series.labels).toHaveLength(7);
    expect(series.values).toHaveLength(7);
    expect(series.values[6]).toBe(100); // today is last
  });
});

describe('serviceMargin', () => {
  it('laba kotor servis = profit / revenue lintas kategori', () => {
    const m = serviceMargin([
      { count: 2, revenue: 1000000, profit: 400000 },
      { count: 1, revenue: 500000, profit: 100000 },
    ]);
    expect(m).toEqual({ units: 3, revenue: 1500000, profit: 500000, pct: (500000 / 1500000) * 100 });
  });
  it('tanpa tiket selesai: pct null, bukan 0%', () => {
    expect(serviceMargin([]).pct).toBeNull();
  });
});

describe('monthPace & targetState', () => {
  it('tanggal 27 dari 30 hari = 0,9', () => {
    expect(monthPace(new Date(2026, 8, 27))).toBeCloseTo(0.9);
  });
  it('13% pada laju 90% = tertinggal; dekat laju = on; 100% = ok', () => {
    expect(targetState(13, 0.9)).toBe('behind');
    expect(targetState(85, 0.9)).toBe('on');
    expect(targetState(100, 0.9)).toBe('ok');
  });
});

describe('dailyRevenueTarget', () => {
  it('sisa target ÷ sisa hari termasuk hari ini; tercapai = 0', () => {
    expect(dailyRevenueTarget(60e6, 0, new Date(2026, 8, 1))).toBe(2e6);
    expect(dailyRevenueTarget(60e6, 36e6, new Date(2026, 8, 20))).toBe(Math.ceil(24e6 / 11));
    expect(dailyRevenueTarget(60e6, 61e6, new Date(2026, 8, 29))).toBe(0);
  });
});

describe('alertAges', () => {
  const now = new Date('2026-09-27T12:00:00Z');
  it('umur tertua per jenis peringatan', () => {
    const ages = alertAges(
      [
        // Tiket yang link-nya sudah dikirim: kartu "link belum dikirim" tidak ikut (L-76).
        { status: 'konfirmasi', pickedUp: false, updatedAt: '2026-09-24T12:00:00Z', linkSentAt: '2026-09-01T00:00:00Z' },
        { status: 'konfirmasi', pickedUp: false, updatedAt: '2026-09-26T12:00:00Z', linkSentAt: '2026-09-01T00:00:00Z' },
        { status: 'selesai', pickedUp: false, updatedAt: '2026-09-27T08:00:00Z', completedAt: '2026-09-20T12:00:00Z', linkSentAt: '2026-09-01T00:00:00Z' },
        { status: 'lunas', pickedUp: true, updatedAt: '2026-09-01T12:00:00Z', linkSentAt: '2026-09-01T00:00:00Z' },
      ],
      now,
    );
    expect(ages).toEqual({ 'estimate-undecided': 3, 'awaiting-pickup': 7 });
  });

  it('umur kartu dibatalkan: dari entri Batal, lalu updatedAt; tiket Selesai tidak ikut', () => {
    const ages = alertAges(
      [
        {
          status: 'batal',
          pickedUp: false,
          updatedAt: '2026-09-26T12:00:00Z',
          history: [{ at: '2026-09-22T09:00:00Z', status: 'batal', by: '', byName: '', note: '', internal: false }],
        },
        { status: 'batal', pickedUp: false, updatedAt: '2026-09-25T12:00:00Z' },
        { status: 'batal', pickedUp: true, updatedAt: '2026-09-01T12:00:00Z' },
        { status: 'selesai', pickedUp: false, updatedAt: '2026-09-27T08:00:00Z', completedAt: '2026-09-26T12:00:00Z' },
      ],
      now,
    );
    expect(ages['cancelled-unreturned']).toBe(5);
    expect(ages['awaiting-pickup']).toBe(1);
  });

  it('estimasi Ditolak dan Disetujui: Ditolak punya umur sendiri, Disetujui tidak tampil', () => {
    const ages = alertAges(
      [
        { status: 'konfirmasi', pickedUp: false, updatedAt: '2026-09-25T12:00:00Z', estimateDecision: 'ditolak', linkSentAt: '2026-09-01T00:00:00Z' },
        { status: 'konfirmasi', pickedUp: false, updatedAt: '2026-09-01T12:00:00Z', estimateDecision: 'disetujui', linkSentAt: '2026-09-01T00:00:00Z' },
      ],
      now,
    );
    expect(ages).toEqual({ 'estimate-rejected': 2 });
  });
});

describe('followUpCounts (F-03.6)', () => {
  const now = Date.parse('2026-09-27T12:00:00Z');
  const t = (over: Record<string, unknown>) => ({ status: 'konfirmasi' as const, updatedAt: '2026-09-27T08:00:00Z', ...over });

  it('tanpa keputusan: baru lewat 2 hari yang dihitung', () => {
    expect(followUpCounts([t({ updatedAt: '2026-09-25T13:00:00Z' })], now)).toEqual({ undecided: 0, rejected: 0 }); // 47 jam
    expect(followUpCounts([t({ updatedAt: '2026-09-25T11:00:00Z' })], now)).toEqual({ undecided: 1, rejected: 0 }); // 49 jam
  });

  it('Ditolak dihitung berapa pun umurnya selama tiket masih di Konfirmasi biaya', () => {
    expect(followUpCounts([t({ estimateDecision: 'ditolak' })], now)).toEqual({ undecided: 0, rejected: 1 });
  });

  it('Disetujui, tahap lain, dan tiket yang sudah dibatalkan tidak dihitung', () => {
    expect(
      followUpCounts(
        [
          t({ estimateDecision: 'disetujui', updatedAt: '2026-09-01T00:00:00Z' }),
          t({ status: 'pengerjaan', updatedAt: '2026-09-01T00:00:00Z' }),
          t({ status: 'batal', estimateDecision: 'ditolak' }),
        ],
        now,
      ),
    ).toEqual({ undecided: 0, rejected: 0 });
  });
});

describe('alertAges — tanpa completedAt', () => {
  it('memakai entri riwayat Selesai, bukan updatedAt', () => {
    const ages = alertAges(
      [
        {
          status: 'lunas',
          pickedUp: false,
          updatedAt: '2026-09-18T12:00:00Z',
          history: [{ at: '2026-09-27T09:00:00Z', status: 'selesai', by: '', byName: '', note: '', internal: false }],
        },
      ],
      new Date('2026-09-27T12:00:00Z'),
    );
    expect(ages['awaiting-pickup']).toBe(0);
  });
});

describe('unit diserahkan, belum lunas (L-74b)', () => {
  const rina = { finalCost: 450000, downPayment: 100000 };

  it('hitungan hanya tiket Selesai yang sudah diserahkan dan masih punya sisa', () => {
    expect(
      handedUnpaidCount([
        { ...rina, status: 'selesai', pickedUp: true },
        { ...rina, status: 'selesai', pickedUp: true, discount: 350000 },
        { ...rina, status: 'selesai', pickedUp: false },
        { ...rina, status: 'lunas', pickedUp: true },
        { ...rina, status: 'selesai', pickedUp: true },
      ]),
    ).toBe(2);
  });

  it('kartu hanya muncul bila ada hitungannya, menaut ke saringan handed', () => {
    expect(computeAlerts({ awaitingPickup: 0 }, []).map((a) => a.kind)).toEqual([]);
    const alerts = computeAlerts({ awaitingPickup: 0 }, [], undefined, 2);
    expect(alerts).toEqual([expect.objectContaining({ kind: 'handed-unpaid', count: 2, href: '/services?pickup=handed' })]);
  });

  it('umur kartu dihitung sejak unit diserahkan, lalu updatedAt', () => {
    const now = new Date('2026-09-27T12:00:00Z');
    const ages = alertAges(
      [
        { ...rina, status: 'selesai', pickedUp: true, pickedUpAt: '2026-09-24T12:00:00Z', updatedAt: '2026-09-26T12:00:00Z' },
        { ...rina, status: 'selesai', pickedUp: true, updatedAt: '2026-09-25T12:00:00Z' },
        // Sudah lunas: tak ikut.
        { ...rina, status: 'lunas', pickedUp: true, pickedUpAt: '2026-09-01T12:00:00Z', updatedAt: '2026-09-01T12:00:00Z' },
      ],
      now,
    );
    expect(ages['handed-unpaid']).toBe(3);
  });
});

describe('diskon servis di ringkasan dan papan teknisi (L-74)', () => {
  it('nilai tiket Lunas memakai tagihan setelah diskon', () => {
    const summary = serviceSummary(
      [
        baseSvc({ id: '1', status: 'lunas', finalCost: 450000, discount: 25000 }),
        baseSvc({ id: '2', status: 'lunas', finalCost: 300000 }),
        // Selesai belum Lunas tidak masuk nilai tiket Lunas, diskon atau tidak.
        baseSvc({ id: '3', status: 'selesai', finalCost: 100000, discount: 10000 }),
      ],
      ...JUNE,
    );
    expect(summary.lunasValue).toBe(725000);
  });
});

describe('link tracking belum dikirim (L-76)', () => {
  const open = (over: Record<string, unknown> = {}) => ({ status: 'diterima' as const, pickedUp: false, updatedAt: '2026-09-27T08:00:00Z', ...over });

  it('kartu muncul bila ada hitungannya dan menaut ke saringan link', () => {
    expect(computeAlerts({ awaitingPickup: 0 }, [], undefined, 0, 0)).toEqual([]);
    expect(computeAlerts({ awaitingPickup: 0 }, [], undefined, 0, 3)).toEqual([
      expect.objectContaining({ kind: 'link-unsent', count: 3, href: '/services?pickup=link' }),
    ]);
  });

  it('umur kartu dihitung sejak tiket dibuat; tiket yang link-nya terkirim, diambil, atau batal tak ikut', () => {
    const now = new Date('2026-09-27T12:00:00Z');
    const ages = alertAges(
      [
        open({ createdAt: '2026-09-24T12:00:00Z' }),
        open({ createdAt: '2026-09-26T12:00:00Z' }),
        open({ createdAt: '2026-09-01T12:00:00Z', linkSentAt: '2026-09-01T13:00:00Z' }),
        open({ createdAt: '2026-09-02T12:00:00Z', pickedUp: true }),
        open({ createdAt: '2026-09-03T12:00:00Z', status: 'batal' as const }),
      ],
      now,
    );
    expect(ages['link-unsent']).toBe(3);
  });
});
