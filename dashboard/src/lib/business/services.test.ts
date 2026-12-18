import { describe, it, expect } from 'vitest';
import {
  warrantyExpiry,
  serviceDeleteBlocker,
  canTransition,
  nextStatuses,
  canSetStatus,
  shouldDeductStock,
  computeStockDeduction,
  computeStockRestore,
  outstandingBalance,
  sparepartCost,
  serviceModalTotal,
  serviceProfit,
  walletDeltasForModalEdit,
  settlementAmount,
  costCorrectionDescription,
  partsStockDelta,
  openClaimFor,
  claimableItems,
  serviceNoFromCorrection,
  splitTotal,
  normalizeSplits,
  validateSplit,
  dpIncomeDescription,
  settlementIncomeDescription,
  isTerminal,
  isActive,
  quickActions,
  isAwaitingPickup,
  isAwaitingReturn,
  discountOf,
  netCost,
  discountLimit,
  discountError,
  canGiveDiscount,
  handoverDue,
  isHandedUnpaid,
  overpaidAmount,
  isUncollected,
  handoverKind,
  historyKind,
  historyKindForStaff,
  PICKUP_NOTE,
  UNPICK_NOTE,
  isUnderWarranty,
  canClaimWarranty,
  retainedDownPayment,
  approvalBlocker,
  estimateReadout,
  previousStage,
  stepBackTarget,
  stepBackClearsDecision,
  canDecideEstimate,
  followUpReason,
  isEstimateLocked,
  cancelledProfit,
  canQuickAddParts,
  withPartAdded,
  finalCostLocked,
  modalDadakanIssue,
  modalDadakanLine,
  modalExpenseDescription,
  approvalOnMove,
  cancelReason,
  serviceCancelReason,
  STATUS_LABELS,
} from './services';
import type { ServiceSparepart } from '@/data/types';

describe('status machine', () => {
  it('allows valid transitions', () => {
    expect(canTransition('diterima', 'diagnosa')).toBe(true);
    expect(canTransition('selesai', 'lunas')).toBe(true);
    // Unit yang tak ditebus bisa dibatalkan. Selesai -> Pengerjaan bukan lagi langkah maju:
    // itu mundur, hanya Admin/Pemilik (L-72b, lihat stepBackTarget).
    expect(canTransition('selesai', 'pengerjaan')).toBe(false);
    expect(canTransition('selesai', 'batal')).toBe(true);
    expect(canTransition('konfirmasi', 'pengerjaan')).toBe(true);
  });
  it('rejects invalid transitions', () => {
    expect(canTransition('diterima', 'lunas')).toBe(false);
    expect(canTransition('lunas', 'pengerjaan')).toBe(false);
  });
  it('lists next statuses', () => {
    // L-72: Selesai hanya dari Pengerjaan (dulu juga dari Konfirmasi biaya dan Tunggu part).
    expect(nextStatuses('konfirmasi')).toEqual(['tunggu', 'pengerjaan', 'batal']);
    // Part kurang saat dikerjakan: kembali Tunggu.
    expect(canTransition('pengerjaan', 'tunggu')).toBe(true);
    expect(canTransition('diterima', 'pengerjaan')).toBe(false);
    expect(nextStatuses('lunas')).toEqual([]);
  });
  it('detects terminal + active states', () => {
    expect(isTerminal('lunas')).toBe(true);
    expect(isTerminal('batal')).toBe(true);
    expect(isTerminal('pengerjaan')).toBe(false);
    expect(isActive('pengerjaan')).toBe(true);
    expect(isActive('lunas')).toBe(false);
  });
  it('detects awaiting-pickup (selesai atau lunas yang belum diambil)', () => {
    // Done/paid statuses that are not yet collected → awaiting pickup.
    expect(isAwaitingPickup({ status: 'selesai', pickedUp: false })).toBe(true);
    expect(isAwaitingPickup({ status: 'lunas', pickedUp: false })).toBe(true);
    // Tiket Batal tidak menunggu diambil: unitnya dikembalikan (L-73, P18.4).
    expect(isAwaitingPickup({ status: 'batal', pickedUp: false })).toBe(false);
    // Already collected → not awaiting, regardless of status.
    expect(isAwaitingPickup({ status: 'lunas', pickedUp: true })).toBe(false);
    // Still in progress → not awaiting pickup even if uncollected.
    expect(isAwaitingPickup({ status: 'pengerjaan', pickedUp: false })).toBe(false);
    expect(isAwaitingPickup({ status: 'diterima', pickedUp: false })).toBe(false);
  });
  it('tiket Batal yang belum diambil menunggu dikembalikan (L-73)', () => {
    expect(isAwaitingReturn({ status: 'batal', pickedUp: false })).toBe(true);
    expect(isAwaitingReturn({ status: 'batal', pickedUp: true })).toBe(false);
    // Hanya Batal: tiket Selesai atau Lunas menunggu diambil, bukan dikembalikan.
    expect(isAwaitingReturn({ status: 'selesai', pickedUp: false })).toBe(false);
    expect(isAwaitingReturn({ status: 'lunas', pickedUp: false })).toBe(false);
    expect(isAwaitingReturn({ status: 'pengerjaan', pickedUp: false })).toBe(false);
  });
  it('isUncollected = unit masih di konter, diambil atau dikembalikan', () => {
    for (const status of ['selesai', 'lunas', 'batal'] as const) {
      expect(isUncollected({ status, pickedUp: false })).toBe(true);
      expect(isUncollected({ status, pickedUp: true })).toBe(false);
    }
    expect(isUncollected({ status: 'konfirmasi', pickedUp: false })).toBe(false);
  });
  it('handoverKind: Dikembalikan hanya untuk tiket Batal', () => {
    expect(handoverKind({ status: 'batal' })).toBe('return');
    for (const status of ['selesai', 'lunas', 'pengerjaan'] as const) {
      expect(handoverKind({ status })).toBe('pickup');
    }
  });
  it('historyKindForStaff: tanda ambil sesudah pembatalan disebut Dikembalikan; nota dan lacak tetap Diambil', () => {
    const history = [
      { status: 'diterima' as const, at: '2026-12-01T01:00:00.000Z' },
      { status: 'batal' as const, at: '2026-12-02T01:00:00.000Z' },
    ];
    const picked = { status: 'edit' as const, note: PICKUP_NOTE, at: '2026-12-05T01:00:00.000Z' };
    const unpicked = { status: 'edit' as const, note: UNPICK_NOTE, at: '2026-12-06T01:00:00.000Z' };
    expect(historyKindForStaff(picked, history)).toBe('return');
    expect(historyKindForStaff(unpicked, history)).toBe('unreturn');
    // Catatan tersimpannya tidak berubah, jadi pembaca lama (nota, halaman lacak) tetap membaca Diambil.
    expect(historyKind(picked)).toBe('pickup');
    expect(historyKind(unpicked)).toBe('unpickup');
    // Unit diambil SEBELUM tiket dibatalkan: tetap Diambil.
    const earlier = { status: 'edit' as const, note: PICKUP_NOTE, at: '2026-12-01T05:00:00.000Z' };
    expect(historyKindForStaff(earlier, history)).toBe('pickup');
    // Tiket tak pernah dibatalkan, dan entri yang bukan tanda ambil, tak berubah.
    expect(historyKindForStaff(picked, [history[0]])).toBe('pickup');
    expect(historyKindForStaff({ status: 'selesai', note: '', at: '2026-12-03T01:00:00.000Z' }, history)).toBe('selesai');
    expect(historyKindForStaff({ status: 'edit', note: 'Ganti nomor', at: '2026-12-05T01:00:00.000Z' }, history)).toBe('edit');
  });
});

describe('role gates', () => {
  it('lets owner/admin set any status', () => {
    expect(canSetStatus('owner', 'lunas')).toBe(true);
    expect(canSetStatus('admin', 'batal')).toBe(true);
  });
  it('blocks staff from settle/cancel', () => {
    expect(canSetStatus('karyawan', 'lunas')).toBe(false);
    expect(canSetStatus('karyawan', 'batal')).toBe(false);
  });
  it('lets staff set work statuses (full pipeline incl. konfirmasi)', () => {
    expect(canSetStatus('karyawan', 'konfirmasi')).toBe(true);
    expect(canSetStatus('karyawan', 'pengerjaan')).toBe(true);
    expect(canSetStatus('karyawan', 'selesai')).toBe(true);
  });
});

describe('deferred stock deduction', () => {
  const sp = (over: Partial<ServiceSparepart>): ServiceSparepart => ({
    itemId: 'i1', name: 'RAM', qty: 1, costPrice: 100, sellPrice: 200, deducted: false, ...over,
  });

  it('deducts at pengerjaan & selesai', () => {
    expect(shouldDeductStock('diterima')).toBe(false);
    expect(shouldDeductStock('pengerjaan')).toBe(true);
    expect(shouldDeductStock('selesai')).toBe(true);
  });
  it('deducts only not-yet-deducted items', () => {
    const parts = [sp({ itemId: 'a', qty: 2 }), sp({ itemId: 'b', deducted: true })];
    const { deductions, updated } = computeStockDeduction(parts, 'pengerjaan');
    expect(deductions).toEqual([{ itemId: 'a', qty: 2 }]);
    expect(updated.every((p) => p.deducted)).toBe(true);
  });
  it('does nothing for non-deducting statuses', () => {
    const parts = [sp({})];
    const { deductions, updated } = computeStockDeduction(parts, 'diagnosa');
    expect(deductions).toEqual([]);
    expect(updated[0].deducted).toBe(false);
  });
  it('skips manual "modal dadakan" lines (no stock to deduct)', () => {
    const parts = [
      sp({ itemId: 'a', qty: 2 }),
      sp({ itemId: null, kind: 'manual', name: 'Beli baut', qty: 1 }),
    ];
    const { deductions, updated } = computeStockDeduction(parts, 'pengerjaan');
    expect(deductions).toEqual([{ itemId: 'a', qty: 2 }]);
    // Manual line is never marked deducted (it has no stock).
    expect(updated.find((p) => p.kind === 'manual')!.deducted).toBe(false);
  });
});

describe('stock restore on cancel', () => {
  const sp = (over: Partial<ServiceSparepart>): ServiceSparepart => ({
    itemId: 'i1', name: 'RAM', qty: 1, costPrice: 100, sellPrice: 200, deducted: false, ...over,
  });

  it('restores only deducted inventory lines and clears their flag', () => {
    const parts = [
      sp({ itemId: 'a', qty: 2, deducted: true }),
      sp({ itemId: 'b', qty: 1, deducted: false }), // never deducted → nothing to give back
    ];
    const { restorations, updated } = computeStockRestore(parts);
    expect(restorations).toEqual([{ itemId: 'a', qty: 2 }]);
    expect(updated[0].deducted).toBe(false); // flipped → no double-restore
    expect(updated[1].deducted).toBe(false);
  });
  it('skips manual lines (no stock; cash reversed via Expense)', () => {
    const parts = [
      sp({ itemId: 'a', qty: 1, deducted: true }),
      sp({ itemId: null, kind: 'manual', name: 'Beli baut', qty: 1, deducted: false }),
    ];
    const { restorations } = computeStockRestore(parts);
    expect(restorations).toEqual([{ itemId: 'a', qty: 1 }]);
  });
  it('part terpakai tidak kembali ke stok dan tetap deducted', () => {
    const parts = [
      sp({ itemId: 'a', qty: 1, deducted: true }),
      sp({ itemId: 'b', qty: 2, deducted: true }),
    ];
    const { restorations, updated } = computeStockRestore(parts, new Set([1]));
    expect(restorations).toEqual([{ itemId: 'a', qty: 1 }]);
    expect(updated.map((p) => p.deducted)).toEqual([false, true]);
  });
  it('is a no-op when nothing was deducted', () => {
    const parts = [sp({ itemId: 'a' }), sp({ itemId: 'b' })];
    const { restorations, updated } = computeStockRestore(parts);
    expect(restorations).toEqual([]);
    expect(updated).toEqual(parts);
  });
});

describe('money helpers', () => {
  const parts: ServiceSparepart[] = [
    { itemId: 'a', name: 'A', qty: 2, costPrice: 50000, sellPrice: 80000, deducted: false },
    { itemId: 'b', name: 'B', qty: 1, costPrice: 30000, sellPrice: 50000, deducted: false },
  ];
  it('computes outstanding balance', () => {
    expect(outstandingBalance({ finalCost: 500000, downPayment: 200000 })).toBe(300000);
    expect(outstandingBalance({ finalCost: 100000, downPayment: 150000 })).toBe(0);
  });
  it('computes sparepart cost (HPP)', () => {
    expect(sparepartCost(parts)).toBe(130000);
  });
  it('computes service profit', () => {
    expect(serviceProfit({ finalCost: 500000, spareparts: parts })).toBe(370000);
  });
  it('serviceModalTotal sums every cost line incl. manual', () => {
    const withManual: ServiceSparepart[] = [
      ...parts,
      { itemId: null, name: 'Beli LCD luar', qty: 1, costPrice: 70000, sellPrice: 0, deducted: false, kind: 'manual' },
    ];
    expect(serviceModalTotal(withManual)).toBe(200000);
  });
  it('profit subtracts manual modal too', () => {
    const withManual: ServiceSparepart[] = [
      ...parts,
      { itemId: null, name: 'Beli LCD luar', qty: 1, costPrice: 70000, sellPrice: 0, deducted: false, kind: 'manual' },
    ];
    expect(serviceProfit({ finalCost: 500000, spareparts: withManual })).toBe(300000);
  });
  it('handles finalCost = 0 (profit negative by modal)', () => {
    expect(serviceProfit({ finalCost: 0, spareparts: parts })).toBe(-130000);
  });
});

describe('walletDeltasForModalEdit (edit modal dadakan)', () => {
  it('nets to a single delta when amount changes on the same wallet', () => {
    // 100k → 150k on W1: refund +100k, debit −150k → net −50k.
    const d = walletDeltasForModalEdit('w1', 100000, 'w1', 150000);
    expect(d.size).toBe(1);
    expect(d.get('w1')).toBe(-50000);
  });
  it('yields no entries for a no-op edit (same wallet, same amount)', () => {
    const d = walletDeltasForModalEdit('w1', 100000, 'w1', 100000);
    expect(d.size).toBe(0);
  });
  it('refunds old wallet and debits new wallet when wallet changes', () => {
    const d = walletDeltasForModalEdit('w1', 100000, 'w2', 100000);
    expect(d.get('w1')).toBe(100000); // refund
    expect(d.get('w2')).toBe(-100000); // new debit
  });
  it('handles a missing old wallet (older lines without walletId)', () => {
    const d = walletDeltasForModalEdit(null, 0, 'w2', 80000);
    expect(d.size).toBe(1);
    expect(d.get('w2')).toBe(-80000);
  });
});

describe('partsStockDelta', () => {
  const part = (itemId: string | null, qty: number, over: Partial<ServiceSparepart> = {}): ServiceSparepart => ({
    itemId,
    name: itemId ?? 'Modal',
    qty,
    costPrice: 0,
    sellPrice: 0,
    deducted: true,
    ...over,
  });
  it('tambah baris = ambil dari rak, hapus baris = kembali ke rak', () => {
    expect(partsStockDelta([], [part('a', 2)])).toEqual([{ itemId: 'a', delta: -2 }]);
    expect(partsStockDelta([part('a', 2), part('b', 1)], [part('b', 1)])).toEqual([{ itemId: 'a', delta: 2 }]);
  });
  it('baris lama baru mengambil stok saat ditandai deducted; baris modal tidak menyentuh stok', () => {
    expect(partsStockDelta([part('a', 3, { deducted: false })], [part('a', 3)])).toEqual([{ itemId: 'a', delta: -3 }]);
    expect(partsStockDelta([], [part(null, 1, { kind: 'manual', deducted: false })])).toEqual([]);
  });
});

describe('claimableItems', () => {
  it('hanya jasa & part yang garansinya masih berlaku; part lama memakai garansi part tiket', () => {
    const part = (name: string, over: Partial<ServiceSparepart> = {}): ServiceSparepart => ({
      itemId: null,
      name,
      qty: 1,
      costPrice: 0,
      sellPrice: 0,
      deducted: false,
      ...over,
    });
    const items = claimableItems(
      {
        warrantyServiceUntil: '2026-09-10', // sudah habis
        warrantyPartsUntil: '2026-10-01',
        spareparts: [
          part('Baterai', { warrantyDays: 90, warrantyUntil: '2026-12-01' }),
          part('LCD', { warrantyDays: 7, warrantyUntil: '2026-09-01' }), // sudah habis
          part('Konektor'), // tiket lama tanpa garansi per part
        ],
      },
      '2026-09-15',
    );
    expect(items).toEqual([
      { kind: 'part', name: 'Baterai', until: '2026-12-01' },
      { kind: 'part', name: 'Konektor', until: '2026-10-01' },
    ]);
  });
});

describe('openClaimFor', () => {
  it('hanya klaim yang belum Lunas/Batal yang menghalangi klaim baru', () => {
    const claims = [
      { warrantyClaimOf: 'o1', status: 'lunas' as const, serviceNo: 'K1' },
      { warrantyClaimOf: 'o1', status: 'pengerjaan' as const, serviceNo: 'K2' },
    ];
    expect(openClaimFor(claims, 'o1')?.serviceNo).toBe('K2');
    expect(openClaimFor(claims.slice(0, 1), 'o1')).toBeUndefined();
  });
});

describe('DP & settlement helpers', () => {
  it('settlementAmount = final − DP, floored at 0', () => {
    expect(settlementAmount(500000, 200000)).toBe(300000);
    expect(settlementAmount(150000, 150000)).toBe(0);
    expect(settlementAmount(100000, 150000)).toBe(0); // DP over-covers → no negative
  });
  it('splitTotal sums leg amounts', () => {
    expect(splitTotal([{ walletId: 'a', amount: 100000 }, { walletId: 'b', amount: 50000 }])).toBe(150000);
    expect(splitTotal([])).toBe(0);
  });
  it('normalizeSplits drops empty wallets and non-positive amounts', () => {
    const clean = normalizeSplits([
      { walletId: 'a', amount: 100000 },
      { walletId: '', amount: 50000 },
      { walletId: 'b', amount: 0 },
    ]);
    expect(clean).toEqual([{ walletId: 'a', amount: 100000 }]);
  });
  it('validateSplit passes when legs cover the target exactly', () => {
    expect(validateSplit([{ walletId: 'a', amount: 200000 }, { walletId: 'b', amount: 100000 }], 300000)).toBeNull();
    // single-wallet payment is a one-leg split
    expect(validateSplit([{ walletId: 'a', amount: 300000 }], 300000)).toBeNull();
  });
  it('validateSplit flags empty and mismatched totals', () => {
    expect(validateSplit([], 300000)).toBe('empty');
    expect(validateSplit([{ walletId: '', amount: 0 }], 300000)).toBe('empty');
    expect(validateSplit([{ walletId: 'a', amount: 250000 }], 300000)).toBe('mismatch');
    expect(validateSplit([{ walletId: 'a', amount: 350000 }], 300000)).toBe('mismatch');
  });
  it('canonical income descriptions are distinct & service-scoped', () => {
    expect(dpIncomeDescription('SRV-1')).toBe('DP servis SRV-1');
    expect(settlementIncomeDescription('SRV-1')).toBe('Pelunasan servis SRV-1');
    // Dicocokkan RPC correct_service_cost (0063) — string yang sama persis.
    expect(costCorrectionDescription('SRV-1')).toBe('Koreksi biaya servis SRV-1');
    expect(serviceNoFromCorrection('Koreksi biaya servis SRV-1')).toBe('SRV-1');
    expect(serviceNoFromCorrection('Pelunasan servis SRV-1')).toBeNull();
    expect(dpIncomeDescription('SRV-1')).not.toBe(settlementIncomeDescription('SRV-1'));
  });
});

describe('warranty claim eligibility', () => {
  it('isUnderWarranty is true while EITHER service or parts warranty is valid (inclusive)', () => {
    // Service only
    expect(
      isUnderWarranty({ warrantyServiceUntil: '2026-07-01', warrantyPartsUntil: null }, '2026-06-15'),
    ).toBe(true);
    // Parts outlast service: still covered after service expires
    expect(
      isUnderWarranty({ warrantyServiceUntil: '2026-06-10', warrantyPartsUntil: '2026-07-01' }, '2026-06-20'),
    ).toBe(true);
    // Inclusive of the last day
    expect(
      isUnderWarranty({ warrantyServiceUntil: '2026-07-01', warrantyPartsUntil: null }, '2026-07-01'),
    ).toBe(true);
    // Past both dates
    expect(
      isUnderWarranty({ warrantyServiceUntil: '2026-07-01', warrantyPartsUntil: '2026-06-20' }, '2026-07-02'),
    ).toBe(false);
    // Neither set
    expect(
      isUnderWarranty({ warrantyServiceUntil: null, warrantyPartsUntil: null }, '2026-06-15'),
    ).toBe(false);
  });

  it('canClaimWarranty only for settled, in-warranty, non-claim tickets', () => {
    const base = {
      status: 'lunas' as const,
      warrantyServiceUntil: '2026-07-01',
      warrantyPartsUntil: '2026-06-15',
      warrantyClaimOf: null,
    };
    expect(canClaimWarranty(base, '2026-06-15')).toBe(true);
    // not settled yet
    expect(canClaimWarranty({ ...base, status: 'selesai' }, '2026-06-15')).toBe(false);
    // both warranties expired
    expect(canClaimWarranty(base, '2026-08-01')).toBe(false);
    // already a claim ticket
    expect(canClaimWarranty({ ...base, warrantyClaimOf: 's-original' }, '2026-06-15')).toBe(false);
  });
});

describe('retainedDownPayment / cancelledProfit', () => {
  const entry = (refund?: number) => ({ at: '2026-06-02T03:00:00.000Z', status: 'batal' as const, by: 'e1', byName: 'A', note: '', internal: false, refund });
  const part = (over: Partial<ServiceSparepart>): ServiceSparepart => ({
    itemId: 'i1', name: 'LCD', qty: 1, costPrice: 40000, sellPrice: 80000, deducted: true, kind: 'inventory', ...over,
  });
  it('is DP minus the recorded refund, only for cancelled tickets', () => {
    expect(retainedDownPayment({ status: 'batal', downPayment: 150000, history: [entry(50000)] })).toBe(100000);
    expect(retainedDownPayment({ status: 'batal', downPayment: 0, history: [] })).toBe(0);
    expect(retainedDownPayment({ status: 'batal', downPayment: 150000, history: [entry()] })).toBeNull();
    expect(retainedDownPayment({ status: 'lunas', downPayment: 150000, history: [] })).toBeNull();
  });
  it('subtracts only costs the shop still carries (used parts + ad-hoc cash)', () => {
    const spareparts = [
      part({}),
      part({ deducted: false, costPrice: 999 }),
      part({ kind: 'manual', itemId: null, deducted: false, costPrice: 10000 }),
    ];
    expect(cancelledProfit({ status: 'batal', downPayment: 100000, history: [entry(0)], spareparts })).toBe(50000);
    expect(cancelledProfit({ status: 'batal', downPayment: 100000, history: [entry()], spareparts })).toBeNull();
  });
});

describe('aksi cepat sparepart di Daftar Servis', () => {
  const line = (over: Partial<ServiceSparepart> = {}): ServiceSparepart => ({
    itemId: 'lcd',
    name: 'LCD',
    qty: 1,
    costPrice: 300000,
    sellPrice: 450000,
    deducted: false,
    kind: 'inventory',
    ...over,
  });

  it('hanya tiket yang masih dikerjakan', () => {
    for (const s of ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan', 'selesai'] as const) {
      expect(canQuickAddParts(s)).toBe(true);
    }
    expect(canQuickAddParts('lunas')).toBe(false);
    expect(canQuickAddParts('batal')).toBe(false);
  });

  it('baris inventori dicatat sudah dipotong stoknya, baris lama tidak berubah', () => {
    const existing = [line({ itemId: 'bat', name: 'Baterai', deducted: true })];
    const next = withPartAdded(existing, line());
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(existing[0]);
    expect(next[1]).toMatchObject({ itemId: 'lcd', deducted: true });
    expect(existing).toHaveLength(1);
  });

  it('baris tanpa item inventori tidak dipaksa dipotong', () => {
    const manual = line({ itemId: null, kind: 'manual', deducted: false });
    expect(withPartAdded([], manual)[0].deducted).toBe(false);
  });

  it('biaya final terkunci hanya saat Selesai/Lunas dengan biaya final', () => {
    expect(finalCostLocked({ status: 'selesai', finalCost: 350000 })).toBe(true);
    expect(finalCostLocked({ status: 'lunas', finalCost: 350000 })).toBe(true);
    expect(finalCostLocked({ status: 'selesai', finalCost: 0 })).toBe(false);
    expect(finalCostLocked({ status: 'pengerjaan', finalCost: 350000 })).toBe(false);
  });
});

describe('modal dadakan: part yang dibeli di luar stok', () => {
  const ok = { name: 'LCD Oppo A5 beli di toko sebelah', partType: 'LCD', amount: 250000, walletId: 'kas' };

  it('memeriksa keterangan, jenis part, nominal, lalu wallet', () => {
    expect(modalDadakanIssue(ok)).toBeNull();
    expect(modalDadakanIssue({ ...ok, name: '   ' })).toBe('serviceDetail.modalNameRequired');
    expect(modalDadakanIssue({ ...ok, partType: '' })).toBe('serviceDetail.modalPartTypeRequired');
    expect(modalDadakanIssue({ ...ok, partType: '   ' })).toBe('serviceDetail.modalPartTypeRequired');
    expect(modalDadakanIssue({ ...ok, amount: 0 })).toBe('serviceDetail.modalAmountRequired');
    expect(modalDadakanIssue({ ...ok, amount: Number.NaN })).toBe('serviceDetail.modalAmountRequired');
    expect(modalDadakanIssue({ ...ok, walletId: '' })).toBe('serviceDetail.modalWalletRequired');
  });

  it('baris manual: tanpa item, tak memotong stok, terhubung ke pengeluarannya', () => {
    const line = modalDadakanLine({ ...ok, name: '  LCD Oppo A5  ' }, 'exp-1');
    expect(line).toEqual({
      itemId: null,
      name: 'LCD Oppo A5',
      qty: 1,
      costPrice: 250000,
      sellPrice: 0,
      deducted: false,
      kind: 'manual',
      expenseId: 'exp-1',
      walletId: 'kas',
      partType: 'LCD',
    });
    expect(withPartAdded([], line)[0].deducted).toBe(false);
    expect(serviceModalTotal([line])).toBe(250000);
  });

  it('keterangan pengeluaran sama untuk catat baru dan ubah', () => {
    expect(modalExpenseDescription('FM-0006', '  LCD Oppo A5 ')).toBe('Modal servis FM-0006 — LCD Oppo A5');
  });
});

describe('serviceDeleteBlocker (hapus tiket, 0101)', () => {
  const clean = { status: 'diterima' as const, downPayment: 0, spareparts: [] };

  it('tiket bersih boleh dihapus, termasuk yang sudah Batal tanpa uang', () => {
    expect(serviceDeleteBlocker(clean, false)).toBeNull();
    expect(serviceDeleteBlocker({ ...clean, status: 'batal' }, false)).toBeNull();
  });

  it('Lunas, DP, sparepart, dan klaim garansi menahan penghapusan', () => {
    expect(serviceDeleteBlocker({ ...clean, status: 'lunas' }, false)).toBe('serviceDelete.blockedLunas');
    expect(serviceDeleteBlocker({ ...clean, downPayment: 50_000 }, false)).toBe('serviceDelete.blockedPaid');
    expect(
      serviceDeleteBlocker(
        { ...clean, spareparts: [{ inventoryId: null, name: 'LCD', qty: 1, cost: 1, price: 1 } as never] },
        false,
      ),
    ).toBe('serviceDelete.blockedParts');
    expect(serviceDeleteBlocker(clean, true)).toBe('serviceDelete.blockedClaim');
  });
});

describe('urutan tahap L-72 (P18.5, P18.16; cermin trigger 0107)', () => {
  it('tiket Biasa: Konfirmasi biaya wajib dilalui; Diagnosa boleh dilewati', () => {
    expect(nextStatuses('diterima')).toEqual(['diagnosa', 'konfirmasi', 'batal']);
    expect(nextStatuses('diagnosa')).toEqual(['konfirmasi', 'batal']);
    expect(canTransition('diterima', 'pengerjaan')).toBe(false);
    expect(canTransition('diagnosa', 'pengerjaan')).toBe(false);
    expect(canTransition('diterima', 'tunggu')).toBe(false);
  });

  it('Selesai hanya dari Pengerjaan, untuk semua jenis tiket', () => {
    for (const from of ['diterima', 'diagnosa', 'konfirmasi', 'tunggu'] as const) {
      expect(canTransition(from, 'selesai')).toBe(false);
      expect(canTransition(from, 'selesai', true)).toBe(false);
    }
    expect(canTransition('pengerjaan', 'selesai')).toBe(true);
  });

  it('Tunggu part boleh dilewati; Tunggu part <-> Pengerjaan; membuka lagi Selesai = mundur, bukan maju', () => {
    expect(canTransition('konfirmasi', 'pengerjaan')).toBe(true);
    expect(canTransition('konfirmasi', 'tunggu')).toBe(true);
    expect(canTransition('tunggu', 'pengerjaan')).toBe(true);
    expect(canTransition('pengerjaan', 'tunggu')).toBe(true);
    expect(canTransition('selesai', 'pengerjaan')).toBe(false);
    expect(nextStatuses('selesai')).toEqual(['lunas', 'batal']);
  });

  it('tiket Express boleh langsung ke Pengerjaan dari Diterima atau Diagnosa, Batal tetap terakhir', () => {
    expect(nextStatuses('diterima', true)).toEqual(['diagnosa', 'konfirmasi', 'pengerjaan', 'batal']);
    expect(nextStatuses('diagnosa', true)).toEqual(['konfirmasi', 'pengerjaan', 'batal']);
    expect(canTransition('diterima', 'pengerjaan', true)).toBe(true);
    expect(canTransition('diterima', 'tunggu', true)).toBe(false);
    expect(canTransition('diterima', 'selesai', true)).toBe(false);
  });

  it('Dibatalkan dari semua tahap kerja; Lunas dan Batal tetap final', () => {
    for (const from of ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan', 'selesai'] as const) {
      expect(canTransition(from, 'batal')).toBe(true);
    }
    expect(nextStatuses('lunas')).toEqual([]);
    expect(nextStatuses('batal')).toEqual([]);
  });
});

describe('kunci persetujuan estimasi (F-03.3, F-03.7)', () => {
  it('tiket Biasa di Konfirmasi biaya: Pengerjaan dan Tunggu part terkunci sampai Disetujui', () => {
    for (const decision of [undefined, null, 'ditolak'] as const) {
      const t = { status: 'konfirmasi' as const, estimateDecision: decision };
      expect(approvalBlocker(t, 'pengerjaan')).toBe('serviceFlow.needApproval');
      expect(approvalBlocker(t, 'tunggu')).toBe('serviceFlow.needApproval');
    }
    const ok = { status: 'konfirmasi' as const, estimateDecision: 'disetujui' as const };
    expect(approvalBlocker(ok, 'pengerjaan')).toBeNull();
    expect(approvalBlocker(ok, 'tunggu')).toBeNull();
  });

  it('tiket Express tidak terkunci; tahap lain tidak dikunci; Batal tak pernah dikunci', () => {
    expect(approvalBlocker({ status: 'diterima', isExpress: true }, 'pengerjaan')).toBeNull();
    expect(approvalBlocker({ status: 'konfirmasi' }, 'batal')).toBeNull();
    expect(approvalBlocker({ status: 'pengerjaan' }, 'tunggu')).toBeNull();
    expect(approvalBlocker({ status: 'selesai' }, 'pengerjaan')).toBeNull();
  });

  it('estimasi yang Disetujui terkunci; keputusan hanya diganti di Konfirmasi biaya', () => {
    expect(isEstimateLocked({ estimateDecision: 'disetujui' })).toBe(true);
    expect(isEstimateLocked({ estimateDecision: 'ditolak' })).toBe(false);
    expect(isEstimateLocked({ estimateDecision: null })).toBe(false);
    expect(isEstimateLocked({})).toBe(false);
    expect(canDecideEstimate({ status: 'konfirmasi' })).toBe(true);
    expect(canDecideEstimate({ status: 'pengerjaan' })).toBe(false);
    expect(canDecideEstimate({ status: 'diagnosa' })).toBe(false);
  });
});

describe('persetujuan saat pindah tahap (L-85)', () => {
  it('tiket Biasa di Konfirmasi biaya belum Disetujui: pindah ke Pengerjaan atau Tunggu part meminta persetujuan', () => {
    for (const decision of [undefined, null, 'ditolak'] as const) {
      const t = { status: 'konfirmasi' as const, estimateDecision: decision };
      expect(approvalOnMove(t, 'pengerjaan')).toBe(true);
      expect(approvalOnMove(t, 'tunggu')).toBe(true);
    }
  });

  it('tidak meminta persetujuan bila sudah Disetujui, tiket Express, tahap tujuan lain, atau bukan dari Konfirmasi biaya', () => {
    expect(approvalOnMove({ status: 'konfirmasi', estimateDecision: 'disetujui' }, 'pengerjaan')).toBe(false);
    expect(approvalOnMove({ status: 'konfirmasi', isExpress: true }, 'pengerjaan')).toBe(false);
    expect(approvalOnMove({ status: 'konfirmasi' }, 'batal')).toBe(false);
    expect(approvalOnMove({ status: 'diterima' }, 'konfirmasi')).toBe(false);
    expect(approvalOnMove({ status: 'tunggu' }, 'pengerjaan')).toBe(false);
  });

  it('sejalan dengan kunci server: yang meminta persetujuan pasti terkunci bila tak dicentang', () => {
    const t = { status: 'konfirmasi' as const };
    expect(approvalOnMove(t, 'pengerjaan')).toBe(approvalBlocker(t, 'pengerjaan') !== null);
  });
});

describe('tombol satu ketukan (L-108, PRD F-03.8)', () => {
  const keys = (t: Parameters<typeof quickActions>[0], role: Parameters<typeof quickActions>[1] = 'admin') =>
    quickActions(t, role).map((a) => a.key);

  it('satu langkah maju per tahap tiket Biasa: Diterima, Diagnosa, Tunggu part, Pengerjaan', () => {
    expect(quickActions({ status: 'diterima' }, 'admin')).toEqual([
      { key: 'startDiagnosis', target: 'diagnosa', approve: false },
    ]);
    expect(quickActions({ status: 'diagnosa' }, 'admin')).toEqual([
      { key: 'submitEstimate', target: 'konfirmasi', approve: false },
    ]);
    expect(quickActions({ status: 'tunggu' }, 'admin')).toEqual([{ key: 'resume', target: 'pengerjaan', approve: false }]);
    expect(quickActions({ status: 'pengerjaan' }, 'admin')).toEqual([{ key: 'waitParts', target: 'tunggu', approve: false }]);
  });

  it('Konfirmasi biaya belum Disetujui: dua tombol setuju mencatat persetujuan, ditambah menolak', () => {
    for (const decision of [undefined, null] as const) {
      expect(quickActions({ status: 'konfirmasi', estimateDecision: decision }, 'admin')).toEqual([
        { key: 'approveWork', target: 'pengerjaan', approve: true },
        { key: 'approveWait', target: 'tunggu', approve: true },
        { key: 'reject', target: 'batal', approve: false },
      ]);
    }
  });

  it('Konfirmasi biaya sudah Disetujui: lanjut tanpa menulis keputusan lagi dan tanpa tombol menolak', () => {
    expect(quickActions({ status: 'konfirmasi', estimateDecision: 'disetujui' }, 'admin')).toEqual([
      { key: 'resume', target: 'pengerjaan', approve: false },
      { key: 'waitParts', target: 'tunggu', approve: false },
    ]);
  });

  it('menolak: Admin/Pemilik membuka Batal; Teknisi (peran karyawan) hanya mencatat ditolak, sekali', () => {
    expect(quickActions({ status: 'konfirmasi' }, 'owner').at(-1)).toEqual({ key: 'reject', target: 'batal', approve: false });
    expect(quickActions({ status: 'konfirmasi' }, 'karyawan').at(-1)).toEqual({ key: 'reject', target: null, approve: false });
    expect(keys({ status: 'konfirmasi', estimateDecision: 'ditolak' }, 'karyawan')).toEqual(['approveWork', 'approveWait']);
    // Admin tetap bisa membatalkan tiket yang sudah dicatat ditolak (kartu "ditolak, belum dibatalkan").
    expect(keys({ status: 'konfirmasi', estimateDecision: 'ditolak' }, 'admin')).toContain('reject');
  });

  it('tiket Express tak mendapat tombol; klaim garansi tak mengajukan estimasi', () => {
    for (const status of ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan'] as const) {
      expect(quickActions({ status, isExpress: true }, 'admin')).toEqual([]);
    }
    expect(keys({ status: 'diagnosa', warrantyClaimOf: 'asal' })).toEqual([]);
    expect(keys({ status: 'diterima', warrantyClaimOf: 'asal' })).toEqual(['startDiagnosis']);
  });

  it('Selesai, Lunas, dan Batal tak punya tombol satu ketukan', () => {
    for (const status of ['selesai', 'lunas', 'batal'] as const) {
      expect(quickActions({ status }, 'owner')).toEqual([]);
    }
  });

  it('setiap tujuan adalah transisi yang sah dan boleh bagi perannya', () => {
    const statuses = ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan'] as const;
    for (const role of ['owner', 'admin', 'karyawan'] as const) {
      for (const status of statuses) {
        for (const decision of [null, 'disetujui', 'ditolak'] as const) {
          for (const a of quickActions({ status, estimateDecision: decision }, role)) {
            if (a.target === null) continue;
            expect(canTransition(status, a.target)).toBe(true);
            expect(canSetStatus(role, a.target)).toBe(true);
          }
        }
      }
    }
  });

  it('yang meminta persetujuan pasti yang memang terkunci tanpa persetujuan (sejalan dengan server)', () => {
    for (const a of quickActions({ status: 'konfirmasi' }, 'admin')) {
      if (a.target && a.target !== 'batal') {
        expect(a.approve).toBe(approvalOnMove({ status: 'konfirmasi' }, a.target));
      }
    }
  });
});

describe('cancelReason (alasan batal dari riwayat; cermin service_cancel_reason di 0120)', () => {
  const h = (status: 'diterima' | 'konfirmasi' | 'batal' | 'edit', note: string) => ({ status, note });

  it('mengambil catatan entri Batal apa adanya, termasuk keterangan part', () => {
    expect(
      cancelReason([
        h('diterima', 'Unit diterima'),
        h('batal', 'Estimasi ditolak pelanggan · Part terpakai: SSD 256GB'),
      ]),
    ).toBe('Estimasi ditolak pelanggan · Part terpakai: SSD 256GB');
  });

  it('memakai entri Batal TERAKHIR dan memangkas spasi', () => {
    expect(cancelReason([h('batal', 'Pertama'), h('edit', 'Dikembalikan'), h('batal', '  Kedua  ')])).toBe('Kedua');
  });

  it('null bila tak ada entri Batal, catatan kosong, atau hanya label tahap (cadangan)', () => {
    expect(cancelReason([])).toBeNull();
    expect(cancelReason([h('diterima', 'Unit diterima')])).toBeNull();
    expect(cancelReason([h('batal', '   ')])).toBeNull();
    expect(cancelReason([h('batal', STATUS_LABELS.batal)])).toBeNull();
  });
});

describe('serviceCancelReason (alasan batal di daftar Servis, L-86)', () => {
  it('cloud: membaca kolom cancel_reason karena daftar tak memuat riwayat', () => {
    expect(serviceCancelReason({ status: 'batal', cancelReason: 'Part layar tidak tersedia' })).toBe('Part layar tidak tersedia');
    expect(serviceCancelReason({ status: 'batal', cancelReason: '  Pelanggan tidak jadi  ' })).toBe('Pelanggan tidak jadi');
  });

  it('lokal: bila kolom belum ada, memakai riwayat', () => {
    expect(serviceCancelReason({ status: 'batal', history: [{ at: '', status: 'batal', by: '', byName: '', note: 'Estimasi ditolak pelanggan', internal: false }] })).toBe(
      'Estimasi ditolak pelanggan',
    );
  });

  it('kolom terisi didahulukan atas riwayat', () => {
    expect(
      serviceCancelReason({
        status: 'batal',
        cancelReason: 'Dari kolom',
        history: [{ at: '', status: 'batal', by: '', byName: '', note: 'Dari riwayat', internal: false }],
      }),
    ).toBe('Dari kolom');
  });

  it('kosong bila tiket tak berstatus Batal, walau kolomnya terisi', () => {
    expect(serviceCancelReason({ status: 'pengerjaan', cancelReason: 'Sisa' })).toBe('');
    expect(serviceCancelReason({ status: 'selesai' })).toBe('');
  });

  it('kosong bila tak ada alasan tertulis (kolom kosong, tanpa riwayat atau catatannya hanya label)', () => {
    expect(serviceCancelReason({ status: 'batal' })).toBe('');
    expect(serviceCancelReason({ status: 'batal', cancelReason: '' })).toBe('');
    expect(serviceCancelReason({ status: 'batal', history: [{ at: '', status: 'batal', by: '', byName: '', note: STATUS_LABELS.batal, internal: false }] })).toBe('');
  });
});

describe('followUpReason (F-03.6)', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const t = (over: Record<string, unknown>) => ({
    status: 'konfirmasi' as const,
    updatedAt: '2026-11-30T08:00:00Z',
    ...over,
  });

  it('tanpa keputusan lebih dari 2 hari', () => {
    expect(followUpReason(t({ updatedAt: '2026-11-27T11:00:00Z' }), now)).toBe('undecided');
    expect(followUpReason(t({ updatedAt: '2026-11-28T13:00:00Z' }), now)).toBeNull();
  });

  it('Ditolak selama masih di Konfirmasi biaya', () => {
    expect(followUpReason(t({ estimateDecision: 'ditolak' }), now)).toBe('rejected');
    expect(followUpReason(t({ estimateDecision: 'ditolak', status: 'batal' }), now)).toBeNull();
  });

  it('Disetujui dan tahap lain tidak pernah perlu ditindaklanjuti', () => {
    expect(followUpReason(t({ estimateDecision: 'disetujui', updatedAt: '2026-01-01T00:00:00Z' }), now)).toBeNull();
    expect(followUpReason(t({ status: 'pengerjaan', updatedAt: '2026-01-01T00:00:00Z' }), now)).toBeNull();
  });
});

describe('estimateReadout (keterangan di panel Biaya)', () => {
  const base = { status: 'konfirmasi' as const, warrantyClaimOf: null };

  it('Konfirmasi biaya tanpa keputusan: menunggu pelanggan', () => {
    expect(estimateReadout(base)).toMatchObject({ key: 'estimateDecision.pending', tone: 'pending' });
  });

  it('Disetujui dan Ditolak membawa pencatat dan waktu', () => {
    const at = '2026-11-30T10:00:00Z';
    expect(estimateReadout({ ...base, estimateDecision: 'disetujui', estimateDecidedAt: at, estimateDecidedByName: 'Sari Dewi' })).toEqual({
      key: 'estimateDecision.approved',
      name: 'Sari Dewi',
      at,
      tone: 'approved',
    });
    expect(estimateReadout({ ...base, estimateDecision: 'ditolak', estimateDecidedByName: 'Sari Dewi' })).toMatchObject({
      key: 'estimateDecision.rejected',
      tone: 'rejected',
    });
  });

  it('Express, klaim garansi, dan tiket lama punya keterangan sendiri', () => {
    const ok = { ...base, status: 'pengerjaan' as const, estimateDecision: 'disetujui' as const };
    expect(estimateReadout({ ...ok, isExpress: true, estimateDecidedByName: 'Sari Dewi' })?.key).toBe('estimateDecision.express');
    expect(estimateReadout({ ...ok, warrantyClaimOf: 't1' })?.key).toBe('estimateDecision.claim');
    expect(estimateReadout({ ...ok, estimateDecidedByName: 'Data lama' })?.key).toBe('estimateDecision.legacy');
  });

  it('tanpa keputusan di luar Konfirmasi biaya: tidak ada keterangan', () => {
    expect(estimateReadout({ ...base, status: 'diterima' })).toBeNull();
    expect(estimateReadout({ ...base, status: 'diagnosa' })).toBeNull();
    expect(estimateReadout({ ...base, status: 'batal' })).toBeNull();
  });
});

describe('mundur tahap satu langkah (L-72b, F-02.4, P21)', () => {
  const h = (...statuses: string[]) => statuses.map((status) => ({ status }));
  const base = { pickedUp: false };

  it('tahap sebelumnya = tahap terdekat yang pernah dilalui menurut riwayat; Diterima selalu ada', () => {
    expect(previousStage('selesai', ['diterima', 'konfirmasi', 'pengerjaan'])).toBe('pengerjaan');
    expect(previousStage('pengerjaan', ['diterima', 'konfirmasi', 'pengerjaan'])).toBe('konfirmasi');
    expect(previousStage('pengerjaan', ['diterima', 'konfirmasi', 'tunggu', 'pengerjaan'])).toBe('tunggu');
    expect(previousStage('tunggu', ['diterima', 'diagnosa', 'konfirmasi', 'tunggu'])).toBe('konfirmasi');
    expect(previousStage('konfirmasi', ['diterima', 'diagnosa', 'konfirmasi'])).toBe('diagnosa');
    // Diagnosa dilewati: dari Konfirmasi biaya kembali ke Diterima.
    expect(previousStage('konfirmasi', ['diterima', 'konfirmasi'])).toBe('diterima');
    expect(previousStage('diagnosa', ['diterima', 'diagnosa'])).toBe('diterima');
    // Express: Pengerjaan langsung dari Diterima.
    expect(previousStage('pengerjaan', ['diterima', 'pengerjaan'])).toBe('diterima');
  });

  it('tanpa tahap sebelumnya: Diterima, Lunas, dan Dibatalkan', () => {
    expect(previousStage('diterima', ['diterima'])).toBeNull();
    expect(previousStage('lunas', ['diterima', 'pengerjaan', 'selesai'])).toBeNull();
    expect(previousStage('batal', ['diterima'])).toBeNull();
  });

  it('riwayat yang berulang (sudah pernah mundur) tetap menunjuk tahap terdekat yang pernah dilalui', () => {
    // Diterima > Konfirmasi > Pengerjaan > mundur ke Konfirmasi > Pengerjaan lagi.
    expect(previousStage('pengerjaan', ['diterima', 'konfirmasi', 'pengerjaan', 'konfirmasi', 'pengerjaan'])).toBe('konfirmasi');
  });

  it('hanya Admin dan Pemilik; Teknisi tidak, termasuk membuka lagi dari Selesai (P21.3)', () => {
    const hist = h('diterima', 'konfirmasi', 'pengerjaan', 'selesai');
    const selesai = { ...base, status: 'selesai' as const };
    expect(stepBackTarget(selesai, 'owner', hist)).toBe('pengerjaan');
    expect(stepBackTarget(selesai, 'admin', hist)).toBe('pengerjaan');
    expect(stepBackTarget(selesai, 'karyawan', hist)).toBeNull();
    expect(stepBackTarget(selesai, null, hist)).toBeNull();
    expect(stepBackTarget(selesai, undefined, hist)).toBeNull();
  });

  it('tidak bisa bila unit sudah diambil, dan tidak untuk Diterima, Lunas, Dibatalkan', () => {
    const hist = h('diterima', 'pengerjaan', 'selesai');
    expect(stepBackTarget({ status: 'selesai', pickedUp: true }, 'owner', hist)).toBeNull();
    expect(stepBackTarget({ status: 'diterima', pickedUp: false }, 'owner', h('diterima'))).toBeNull();
    expect(stepBackTarget({ status: 'lunas', pickedUp: false }, 'owner', hist)).toBeNull();
    expect(stepBackTarget({ status: 'batal', pickedUp: false }, 'owner', hist)).toBeNull();
  });

  it('keputusan dihapus bila mundur sampai Konfirmasi biaya atau sebelumnya; tidak untuk Express atau tiket tanpa keputusan', () => {
    const decided = { estimateDecision: 'disetujui' as const };
    expect(stepBackClearsDecision(decided, 'konfirmasi')).toBe(true);
    expect(stepBackClearsDecision(decided, 'diagnosa')).toBe(true);
    expect(stepBackClearsDecision(decided, 'diterima')).toBe(true);
    expect(stepBackClearsDecision(decided, 'tunggu')).toBe(false);
    expect(stepBackClearsDecision(decided, 'pengerjaan')).toBe(false);
    expect(stepBackClearsDecision({ ...decided, isExpress: true }, 'diterima')).toBe(false);
    expect(stepBackClearsDecision({ estimateDecision: null }, 'konfirmasi')).toBe(false);
    expect(stepBackClearsDecision({}, 'konfirmasi')).toBe(false);
  });
});

describe('diskon servis (L-74)', () => {
  // Pak Budi, HP Samsung A54: biaya final Rp450.000, DP Rp100.000, diskon Rp25.000.
  const budi = { finalCost: 450_000, downPayment: 100_000, discount: 25_000 };

  it('tagihan = biaya final - diskon; sisa dihitung dari tagihan', () => {
    expect(discountOf({})).toBe(0);
    expect(discountOf({ discount: 25_000 })).toBe(25_000);
    expect(netCost(budi)).toBe(425_000);
    expect(outstandingBalance(budi)).toBe(325_000);
    // Tanpa diskon, hitungan lama tidak berubah.
    expect(outstandingBalance({ finalCost: 450_000, downPayment: 100_000 })).toBe(350_000);
  });

  it('tagihan tak pernah negatif', () => {
    expect(netCost({ finalCost: 10_000, discount: 25_000 })).toBe(0);
    expect(outstandingBalance({ finalCost: 10_000, downPayment: 0, discount: 25_000 })).toBe(0);
  });

  it('pelunasan dan kelebihan DP memakai tagihan setelah diskon', () => {
    expect(settlementAmount(450_000, 100_000, 25_000)).toBe(325_000);
    expect(settlementAmount(450_000, 100_000)).toBe(350_000);
    expect(overpaidAmount(450_000, 100_000, 25_000)).toBe(0);
    // DP Rp430.000 dan diskon sebesar sisa Rp20.000: tagihan = DP, tak ada kelebihan baru.
    expect(overpaidAmount(450_000, 430_000, 20_000)).toBe(0);
    expect(overpaidAmount(250_000, 300_000)).toBe(50_000);
  });

  it('laba tiket dihitung dari tagihan setelah diskon', () => {
    const parts = [{ qty: 1, costPrice: 200_000 }] as never;
    expect(serviceProfit({ finalCost: 450_000, spareparts: parts })).toBe(250_000);
    expect(serviceProfit({ finalCost: 450_000, discount: 25_000, spareparts: parts })).toBe(225_000);
  });

  it('batas diskon = sisa tagihan sebelum diskon (P23.3)', () => {
    expect(discountLimit({ finalCost: 450_000, downPayment: 100_000 })).toBe(350_000);
    expect(discountLimit({ finalCost: 450_000, downPayment: 430_000 })).toBe(20_000);
    expect(discountLimit({ finalCost: 100_000, downPayment: 150_000 })).toBe(0);
  });

  it('nominal diskon: 0 sah (hapus), melebihi batas atau bukan bilangan bulat ditolak', () => {
    expect(discountError(0, 350_000)).toBeNull();
    expect(discountError(25_000, 350_000)).toBeNull();
    expect(discountError(350_000, 350_000)).toBeNull();
    expect(discountError(350_001, 350_000)).toBe('discount.tooBig');
    expect(discountError(-1, 350_000)).toBe('discount.invalid');
    expect(discountError(1.5, 350_000)).toBe('discount.invalid');
    expect(discountError(Number.NaN, 350_000)).toBe('discount.invalid');
  });

  it('hanya Admin dan Pemilik, hanya saat Selesai, hanya bila biaya final ada', () => {
    const selesai = { status: 'selesai' as const, finalCost: 450_000 };
    expect(canGiveDiscount('owner', selesai)).toBe(true);
    expect(canGiveDiscount('admin', selesai)).toBe(true);
    expect(canGiveDiscount('karyawan', selesai)).toBe(false);
    expect(canGiveDiscount(undefined, selesai)).toBe(false);
    for (const status of ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan', 'lunas', 'batal'] as const) {
      expect(canGiveDiscount('owner', { status, finalCost: 450_000 }), status).toBe(false);
    }
    expect(canGiveDiscount('owner', { status: 'selesai', finalCost: 0 })).toBe(false);
  });
});

describe('serah dengan sisa tagihan (L-74b)', () => {
  // Bu Rina: biaya final Rp450.000, DP Rp100.000, sisa Rp350.000.
  const rina = { pickedUp: false, finalCost: 450_000, downPayment: 100_000 };

  it('handoverDue = sisa tagihan bila tiket Selesai dan unit belum diserahkan', () => {
    expect(handoverDue({ ...rina, status: 'selesai' })).toBe(350_000);
    // Diskon mengurangi sisa; bila habis, tak ada yang perlu dialasankan.
    expect(handoverDue({ ...rina, status: 'selesai', discount: 25_000 })).toBe(325_000);
    expect(handoverDue({ ...rina, status: 'selesai', discount: 350_000 })).toBe(0);
    expect(handoverDue({ ...rina, status: 'selesai', downPayment: 450_000 })).toBe(0);
  });

  it('handoverDue nol di luar tiket Selesai atau sesudah diserahkan', () => {
    for (const status of ['diterima', 'pengerjaan', 'lunas', 'batal'] as const) {
      expect(handoverDue({ ...rina, status }), status).toBe(0);
    }
    expect(handoverDue({ ...rina, status: 'selesai', pickedUp: true })).toBe(0);
  });

  it('isHandedUnpaid: Selesai, sudah diserahkan, sisa masih ada', () => {
    expect(isHandedUnpaid({ ...rina, status: 'selesai', pickedUp: true })).toBe(true);
    expect(isHandedUnpaid({ ...rina, status: 'selesai', pickedUp: true, discount: 350_000 })).toBe(false);
    expect(isHandedUnpaid({ ...rina, status: 'selesai', pickedUp: false })).toBe(false);
    // Lunas dan Batal tak punya sisa yang dikunci: tidak ikut kartu.
    expect(isHandedUnpaid({ ...rina, status: 'lunas', pickedUp: true })).toBe(false);
    expect(isHandedUnpaid({ ...rina, status: 'batal', pickedUp: true })).toBe(false);
  });
});

describe('warrantyExpiry (L-81, P18.30)', () => {
  // Tiket Bu Rina: garansi jasa 30 hari habis 12 Nov, garansi LCD 90 hari habis 12 Des.
  const rina = {
    warrantyServiceUntil: '2026-11-12',
    warrantyPartsUntil: '2026-12-12',
    spareparts: [{ name: 'LCD', warrantyDays: 90, warrantyUntil: '2026-12-12' }] as never,
  };

  it('garansi yang berakhir paling akhir (sparepart 12 Des) disebut bila semuanya sudah habis', () => {
    expect(warrantyExpiry(rina, '2026-12-20')).toEqual({ kind: 'sparepart', date: '2026-12-12' });
  });

  it('jasa disebut bila jasa yang berakhir paling akhir', () => {
    expect(warrantyExpiry({ warrantyServiceUntil: '2026-11-12', warrantyPartsUntil: '2026-11-01' }, '2026-12-20')).toEqual({
      kind: 'jasa',
      date: '2026-11-12',
    });
  });

  it('masih ada garansi yang berjalan (hari berakhir masih sah): null', () => {
    expect(warrantyExpiry(rina, '2026-12-12')).toBeNull();
    expect(warrantyExpiry(rina, '2026-12-01')).toBeNull();
  });

  it('tanpa tanggal garansi sama sekali: null (tak ada yang berakhir)', () => {
    expect(warrantyExpiry({ warrantyServiceUntil: null, warrantyPartsUntil: null }, '2026-12-20')).toBeNull();
  });

  it('garansi per part yang paling akhir dipakai walau kolom garansi part kosong', () => {
    expect(
      warrantyExpiry(
        { warrantyServiceUntil: '2026-11-12', warrantyPartsUntil: null, spareparts: [{ name: 'Baterai', warrantyDays: 60, warrantyUntil: '2026-12-01' }] as never },
        '2026-12-20',
      ),
    ).toEqual({ kind: 'sparepart', date: '2026-12-01' });
  });

  it('tanggal bertanda waktu dipangkas ke hari', () => {
    expect(warrantyExpiry({ warrantyServiceUntil: '2026-11-12T00:00:00.000Z', warrantyPartsUntil: null }, '2026-12-20')?.date).toBe('2026-11-12');
  });
});

