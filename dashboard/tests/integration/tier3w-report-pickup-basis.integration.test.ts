/**
 * TIER 3W: Laporan menurut tanggal Diambil dan tiket per tahap menurut tanggal tahap (migrasi 0116, L-80).
 *
 * Keputusan Pemilik P18.27, P18.39, P30 (PRD F-12): omzet dan biaya barang tiket masuk ke periode unit
 * Diambil (tiket Dibatalkan: periode batal); jumlah tiket per tahap menurut tanggal tahap itu.
 * Contoh utama: HP Pak Budi biaya Rp450.000, diskon Rp25.000, modal Rp100.000, Selesai 28 Nov, Diambil 3 Des
 * masuk Desember, bukan November.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0116.sql (PostgreSQL 16 lokal). Berkas ini baru bisa
 * dijalankan setelah proyek Supabase Nuara ada (L-44). Tahun uji 2031 agar tak bercampur data lain.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;

const ticket = async (over: Record<string, unknown>) => {
  seq += 1;
  const { error } = await ctx.admin.from('services').insert({
    org_id: ctx.orgA,
    service_no: `RPT-${ctx.runId}-${seq}`,
    device: 'Unit uji',
    category: 'HP',
    customer_name: 'Uji',
    status: 'selesai',
    final_cost: 0,
    discount: 0,
    down_payment: 0,
    spareparts: [],
    history: [],
    ...over,
  });
  if (error) throw new Error(`tiket uji: ${error.message}`);
};

const profit = async (from: string, to: string, category?: string) => {
  const { data, error } = await ctx.ownerA.client.rpc('category_profit', { p_org_id: ctx.orgA, p_from: from, p_to: to, p_outlet_id: null });
  expect(error).toBeNull();
  return ((data ?? []) as { category: string; units: number; revenue: number; profit: number }[]).filter((r) => !category || r.category === category);
};

const stages = async (from: string, to: string) => {
  const { data, error } = await ctx.ownerA.client.rpc('service_stage_counts', { p_org_id: ctx.orgA, p_from: from, p_to: to, p_outlet_id: null });
  expect(error).toBeNull();
  return Object.fromEntries(((data ?? []) as { stage: string; n: number }[]).map((r) => [r.stage, Number(r.n)]));
};

const NOV = ['2031-11-01T00:00:00+07:00', '2031-12-01T00:00:00+07:00'] as const;
const DEC = ['2031-12-01T00:00:00+07:00', '2032-01-01T00:00:00+07:00'] as const;

d('tier3w: Laporan menurut tanggal Diambil (0116)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
    // HP Pak Budi: Selesai 28 Nov, Diambil 3 Des.
    await ticket({
      category: 'HP',
      final_cost: 450000,
      discount: 25000,
      spareparts: [{ name: 'Part', qty: 1, costPrice: 100000, kind: 'inventory', deducted: true }],
      created_at: '2031-11-25T10:00:00+07:00',
      completed_at: '2031-11-28T15:00:00+07:00',
      picked_up: true,
      picked_up_at: '2031-12-03T11:00:00+07:00',
    });
    // Selesai 20 Nov, belum diambil.
    await ticket({ category: 'HP', final_cost: 700000, created_at: '2031-11-15T10:00:00+07:00', completed_at: '2031-11-20T15:00:00+07:00' });
    // Masuk 29 Okt, selesai 3 Nov.
    await ticket({ category: 'Laptop', final_cost: 250000, created_at: '2031-10-29T10:00:00+07:00', completed_at: '2031-11-03T10:00:00+07:00' });
    // Lunas, diambil 29 Nov.
    await ticket({ category: 'Laptop', status: 'lunas', final_cost: 300000, created_at: '2031-10-20T10:00:00+07:00', completed_at: '2031-10-28T15:00:00+07:00', picked_up: true, picked_up_at: '2031-11-29T09:00:00+07:00' });
    // Dibatalkan 10 Des (DP 100.000, refund 50.000), dikembalikan 12 Des.
    await ticket({
      category: 'Printer',
      status: 'batal',
      down_payment: 100000,
      created_at: '2031-12-02T10:00:00+07:00',
      picked_up: true,
      picked_up_at: '2031-12-12T10:00:00+07:00',
      // category_profit menyaring tiket batal dengan updated_at >= awal periode (0116). Di data nyata updated_at
      // tak pernah lebih lama dari entri batal; di sini tahun uji 2031 ada di depan jam sistem, jadi diisi manual.
      updated_at: '2031-12-12T10:00:00+07:00',
      history: [{ at: '2031-12-10T10:00:00+07:00', status: 'batal', by: '', byName: 'Uji', note: 'Tidak jadi', internal: false, refund: 50000 }],
    });
    const refund = await ctx.admin.from('expenses').insert({ org_id: ctx.orgA, date: '2031-12-10', category: 'Refund', amount: 50000, description: `Refund DP servis RPT-${ctx.runId}-5` });
    if (refund.error) throw new Error(refund.error.message);
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('HP Pak Budi masuk Desember (tagihan 425.000, laba 325.000), bukan November', async () => {
    expect(await profit(...DEC, 'HP')).toMatchObject([{ units: 1, revenue: 425000, profit: 325000 }]);
    expect(await profit(...NOV, 'HP')).toEqual([]);
  });

  it('November memuat tiket yang diambil di November; Selesai yang belum diambil belum dihitung', async () => {
    const nov = await profit(...NOV);
    expect(nov.reduce((n, r) => n + Number(r.units), 0)).toBe(1);
    expect(nov.reduce((n, r) => n + Number(r.revenue), 0)).toBe(300000);
  });

  it('tiket Dibatalkan: DP yang ditahan (50.000) masuk Desember tanpa menambah unit', async () => {
    expect(await profit(...DEC, 'Printer')).toMatchObject([{ units: 0, revenue: 50000, profit: 50000 }]);
  });

  it('tiket per tahap menurut tanggal tahap: masuk 29 Okt dan selesai 3 Nov tak bergeser', async () => {
    const oct = await stages('2031-10-01T00:00:00+07:00', '2031-11-01T00:00:00+07:00');
    expect(oct).toMatchObject({ masuk: 2, selesai: 1 }); // masuk: Laptop 29 Okt, Lunas 20 Okt; selesai: Lunas 28 Okt
    const nov = await stages(...NOV);
    expect(nov.selesai).toBe(3); // Pak Budi 28 Nov, 20 Nov, Laptop 3 Nov
    expect(nov.diambil).toBe(1); // Lunas 29 Nov
  });

  it('Desember: diambil 1 (Pak Budi), dibatalkan 1, dikembalikan 1; batal yang dikembalikan tak dihitung diambil', async () => {
    const dec = await stages(...DEC);
    expect(dec).toMatchObject({ diambil: 1, dibatalkan: 1, dikembalikan: 1 });
  });

  it('fungsi tahap tertutup bagi pengguna belum masuk', async () => {
    const { makeAnon } = await import('./helpers');
    const r = await makeAnon().rpc('service_stage_counts', { p_org_id: ctx.orgA, p_from: DEC[0], p_to: DEC[1], p_outlet_id: null });
    expect(r.error).not.toBeNull();
  });
});
