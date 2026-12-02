/**
 * TIER 3X: uang keluar tak boleh melebihi saldo akun; pesan stok kurang menyebut sisa (migrasi 0117, L-81).
 *
 * Keputusan Pemilik P18.25 dan P18.26 (PRD F-09.4, F-11.2). Contoh utama: pengeluaran Rp500.000 dari
 * Kas Laci bersaldo Rp300.000 ditolak dengan "Saldo Kas Laci tidak cukup (tersisa Rp 300.000)"; stok LCD
 * sisa 2 diminta 3 menyebut sisa 2.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0117.sql (PostgreSQL 16 lokal, 38 pemeriksaan). Berkas ini
 * baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let laci: string;
let besar: string;
let lcd: string;

const saldo = async (id: string) => Number((await ctx.admin.from('wallets').select('balance').eq('id', id).single()).data?.balance);
const expense = (walletId: string, amount: number, description: string) =>
  ctx.ownerA.client.rpc('record_finance_entry', {
    p_org_id: ctx.orgA,
    p_kind: 'expense',
    p_date: new Date().toISOString().slice(0, 10),
    p_category: 'Operasional',
    p_amount: amount,
    p_wallet_id: walletId,
    p_description: description,
  });

d('tier3x: uang keluar melebihi saldo (0117)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
    const w = await ctx.admin
      .from('wallets')
      .insert([
        { org_id: ctx.orgA, name: 'Kas Laci', balance: 300000 },
        { org_id: ctx.orgA, name: 'Kas Besar', balance: 1000000 },
      ])
      .select('id, name');
    if (w.error || !w.data) throw new Error(`akun uji: ${w.error?.message}`);
    laci = w.data.find((x) => x.name === 'Kas Laci')!.id as string;
    besar = w.data.find((x) => x.name === 'Kas Besar')!.id as string;
    const item = await ctx.admin.from('inventory_items').insert({ org_id: ctx.orgA, name: 'LCD A54', stock: 2, cost_price: 150000 }).select('id').single();
    if (item.error || !item.data) throw new Error(`barang uji: ${item.error?.message}`);
    lcd = item.data.id as string;
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('pengeluaran Rp500.000 dari Kas Laci bersaldo Rp300.000 ditolak, saldo dan baris tak berubah', async () => {
    const r = await expense(laci, 500000, 'Beli galon uji');
    expect(r.error?.message).toContain('Saldo Kas Laci tidak cukup (tersisa Rp 300.000)');
    expect(await saldo(laci)).toBe(300000);
    const rows = await ctx.admin.from('expenses').select('id').eq('org_id', ctx.orgA).eq('description', 'Beli galon uji');
    expect(rows.data ?? []).toHaveLength(0);
  });

  it('tepat sebesar saldo lolos; satu rupiah lagi ditolak', async () => {
    expect((await expense(laci, 300000, 'Habiskan uji')).error).toBeNull();
    expect(await saldo(laci)).toBe(0);
    expect((await expense(laci, 1, 'Satu uji')).error?.message).toContain('tersisa Rp 0');
  });

  it('mengubah pengeluaran: selisih yang dihitung; melebihi saldo ditolak', async () => {
    const made = await expense(besar, 200000, 'Ubah uji');
    expect(made.error).toBeNull();
    const id = made.data as string;
    const update = (amount: number) =>
      ctx.ownerA.client.rpc('update_finance_entry', {
        p_org_id: ctx.orgA,
        p_kind: 'expense',
        p_id: id,
        p_date: new Date().toISOString().slice(0, 10),
        p_category: 'Operasional',
        p_amount: amount,
        p_wallet_id: besar,
        p_description: 'Ubah uji',
      });
    expect((await update(900000)).error).toBeNull(); // selisih 700.000 <= saldo 800.000
    expect((await update(2000000)).error?.message).toContain('Saldo Kas Besar tidak cukup');
  });

  it('barang masuk melebihi saldo ditolak dan stok tak berubah', async () => {
    const r = await ctx.ownerA.client.rpc('purchase_inventory_stock', {
      p_org_id: ctx.orgA,
      p_item_id: lcd,
      p_qty: 3,
      p_unit_cost: 1000000,
      p_outlet_id: null,
      p_wallet_id: besar,
    });
    expect(r.error?.message).toContain('Saldo Kas Besar tidak cukup');
    expect(Number((await ctx.admin.from('inventory_items').select('stock').eq('id', lcd).single()).data?.stock)).toBe(2);
  });

  it('koreksi stok yang membuatnya negatif menyebut sisa stok', async () => {
    const r = await ctx.ownerA.client.rpc('adjust_inventory_stock', { p_org_id: ctx.orgA, p_item_id: lcd, p_delta: -3 });
    expect(r.error?.message).toContain('Stok LCD A54 tinggal 2, perubahan -3 membuatnya negatif');
  });

  it('stok LCD sisa 2 diminta 3 di tiket menyebut sisa 2 dan jumlah diminta', async () => {
    const s = await ctx.admin
      .from('services')
      .insert({ org_id: ctx.orgA, service_no: `WLT-${ctx.runId}`, device: 'HP A54', customer_name: 'Bu Rina', status: 'pengerjaan' })
      .select('id')
      .single();
    if (s.error || !s.data) throw new Error(s.error?.message);
    const r = await ctx.ownerA.client.rpc('update_service_parts', {
      p_org_id: ctx.orgA,
      p_service_id: s.data.id,
      p_spareparts: [{ itemId: lcd, name: 'LCD A54', qty: 3, costPrice: 150000, sellPrice: 0, deducted: true, kind: 'inventory' }],
    });
    expect(r.error?.message).toContain('Stok LCD A54 tinggal 2, diminta 3');
  });

  it('pembantu penjaga saldo tertutup bagi klien', async () => {
    const r = await ctx.ownerA.client.rpc('assert_wallet_covers', { p_org_id: ctx.orgA, p_wallet_id: laci, p_need: 1 });
    expect(r.error).not.toBeNull();
  });
});
