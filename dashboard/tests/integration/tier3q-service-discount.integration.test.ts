/**
 * TIER 3Q — diskon servis (migrasi 0110, L-74).
 *
 * Keputusan Pemilik P18.2 dan P23 (PRD F-07.2, F-07.3):
 *   - Admin dan Pemilik memberi diskon selama tiket Selesai, setelah biaya final ada;
 *   - paling besar sisa tagihan (biaya final dikurangi DP);
 *   - stempel siapa dan kapan dari server;
 *   - pelunasan = tagihan setelah diskon; Lunas mengunci diskon; mundur dari Selesai menghapusnya.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0110.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;
const entry = (status: string, reason?: string) => ({
  at: new Date().toISOString(),
  status,
  by: '',
  byName: 'Uji',
  note: reason ?? status,
  internal: !!reason,
  ...(reason ? { reason } : {}),
});

/** Pak Budi: Selesai, biaya final Rp450.000, DP Rp100.000. Dibuat service_role supaya angkanya bebas. */
const seed = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const { data, error } = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `DSK-${ctx.runId}-${seq}`,
      device: 'HP Samsung A54',
      customer_name: 'Budi Santoso',
      category: 'HP',
      status: 'selesai',
      final_cost: 450_000,
      down_payment: 100_000,
      history: [entry('diterima'), entry('pengerjaan'), entry('selesai')],
      ...over,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed: ${error?.message}`);
  return data.id as string;
};

const setDiscount = (actor: { client: TenantCtx['adminA']['client'] }, id: string, discount: number) =>
  actor.client.from('services').update({ discount }).eq('id', id).select('id, discount, discount_by_name, discount_at');

d('tier3q — diskon servis (0110)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('Admin dan Pemilik memberi diskon; stempel nama dan waktu dari server', async () => {
    const id = await seed();
    const { data, error } = await setDiscount(ctx.adminA, id, 25_000);
    expect(error).toBeNull();
    expect(data?.[0]?.discount).toBe(25_000);
    expect(data?.[0]?.discount_by_name).toBeTruthy();
    expect(data?.[0]?.discount_at).toBeTruthy();
    expect((await setDiscount(ctx.ownerA, id, 30_000)).error).toBeNull();
  });

  it('diskon melebihi sisa tagihan ditolak; sebesar sisa diterima', async () => {
    const id = await seed();
    const tooBig = await setDiscount(ctx.adminA, id, 360_000);
    expect(tooBig.error?.message).toContain('Diskon melebihi sisa tagihan Rp 350.000.');
    expect((await setDiscount(ctx.adminA, id, 350_000)).error).toBeNull();
  });

  it('Teknisi tidak bisa memberi diskon, walau tiketnya sendiri', async () => {
    const id = await seed({ technician_id: ctx.karyawanA.membershipId, technician_name: 'Karyawan A' });
    expect((await setDiscount(ctx.karyawanA, id, 1_000)).error?.message).toContain(
      'Hanya Admin atau Pemilik yang bisa memberi diskon.',
    );
  });

  it('hanya saat Selesai dan setelah biaya final ada', async () => {
    const working = await seed({ status: 'pengerjaan', final_cost: 0, down_payment: 0 });
    expect((await setDiscount(ctx.adminA, working, 1_000)).error?.message).toContain('Diskon hanya bisa diisi saat tiket Selesai.');
    const noFinal = await seed({ final_cost: 0, down_payment: 0 });
    expect((await setDiscount(ctx.adminA, noFinal, 1_000)).error?.message).toContain('Isi biaya final dulu sebelum memberi diskon.');
  });

  it('pelunasan memakai tagihan setelah diskon; Lunas mengunci diskon', async () => {
    const id = await seed();
    expect((await setDiscount(ctx.adminA, id, 25_000)).error).toBeNull();
    // Toko uji dibuat langsung oleh service_role dan belum punya akun kas; lunas butuh satu akun.
    const walletIns = await ctx.admin.from('wallets').insert({ org_id: ctx.orgA, name: 'Tunai', balance: 0 }).select('id').single();
    if (walletIns.error) throw new Error(`wallet uji: ${walletIns.error.message}`);
    const wallet = walletIns.data;
    const history = [entry('diterima'), entry('pengerjaan'), entry('selesai'), entry('lunas')];
    const wrong = await ctx.adminA.client.rpc('settle_service', {
      p_org_id: ctx.orgA,
      p_service_id: id,
      p_payments: [{ walletId: wallet?.id, amount: 350_000 }],
      p_history: history,
    });
    expect(wrong.error?.message).toContain('harus sama dengan sisa tagihan (325000');
    const ok = await ctx.adminA.client.rpc('settle_service', {
      p_org_id: ctx.orgA,
      p_service_id: id,
      p_payments: [{ walletId: wallet?.id, amount: 325_000 }],
      p_history: history,
    });
    expect(ok.error).toBeNull();
    expect((await setDiscount(ctx.adminA, id, 0)).error?.message).toContain('Diskon hanya bisa diisi saat tiket Selesai.');
  });

  it('mundur dari Selesai menghapus diskon dan stempelnya', async () => {
    const id = await seed();
    expect((await setDiscount(ctx.adminA, id, 25_000)).error).toBeNull();
    const { data: row } = await ctx.admin.from('services').select('history').eq('id', id).single();
    const { data, error } = await ctx.adminA.client
      .from('services')
      .update({ status: 'pengerjaan', history: [...((row?.history as unknown[]) ?? []), entry('pengerjaan', 'Biaya berubah')] })
      .eq('id', id)
      .select('discount, discount_by_name, discount_at');
    expect(error).toBeNull();
    expect(data?.[0]).toEqual({ discount: 0, discount_by_name: '', discount_at: null });
  });
});
