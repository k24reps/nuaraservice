/**
 * TIER 3P — hitungan "belum dikembalikan" di `service_summary` (migrasi 0109, L-73).
 *
 * Keputusan Pemilik P18.4 dan P22.2 (PRD F-02.10): tiket Dibatalkan yang unitnya
 * belum diserahkan dihitung terpisah dari tiket Selesai atau Lunas yang belum
 * diambil. Hanya hitungan; tak ada kolom atau uang yang berubah.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0109.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type Actor, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;

const seed = async (status: string, pickedUp: boolean, archived = false) => {
  seq += 1;
  const { data, error } = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `RET-${ctx.runId}-${seq}`,
      device: 'Laptop Uji',
      customer_name: 'Pelanggan Uji',
      status,
      picked_up: pickedUp,
      archived,
      history: [],
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed: ${error?.message}`);
  return data.id as string;
};

const summary = async (actor: Actor) => {
  const { data, error } = await actor.client.rpc('service_summary', {
    p_org_id: ctx.orgA,
    p_outlet_id: null,
    p_from: new Date(Date.now() - 86_400_000).toISOString(),
    p_to: new Date(Date.now() + 86_400_000).toISOString(),
  });
  if (error) throw new Error(`service_summary: ${error.message}`);
  const r = data as Record<string, number>;
  return { awaiting: Number(r.awaiting_pickup), unreturned: Number(r.cancelled_unreturned) };
};

d('tier3p — hitungan belum dikembalikan (0109)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('menunggu diambil hanya Selesai dan Lunas; belum dikembalikan hanya Batal yang belum diambil', async () => {
    const base = await summary(ctx.adminA);
    await seed('selesai', false);
    await seed('lunas', false);
    await seed('lunas', true);
    const rina = await seed('batal', false);
    await seed('batal', false);
    await seed('batal', true);
    await seed('batal', false, true); // arsip tidak dihitung
    await seed('pengerjaan', false);
    const after = await summary(ctx.adminA);
    expect(after.awaiting - base.awaiting).toBe(2);
    expect(after.unreturned - base.unreturned).toBe(2);

    // Ditandai dikembalikan (tanda `picked_up`): turun satu, hitungan lain tetap.
    const { error } = await ctx.adminA.client.from('services').update({ picked_up: true }).eq('id', rina);
    expect(error).toBeNull();
    const returned = await summary(ctx.adminA);
    expect(returned.unreturned - base.unreturned).toBe(1);
    expect(returned.awaiting - base.awaiting).toBe(2);
  });

  it('hitungan yang sama untuk Pemilik dan Teknisi (hitungan tiket, bukan data pribadi)', async () => {
    const [owner, admin, karyawan] = await Promise.all([summary(ctx.ownerA), summary(ctx.adminA), summary(ctx.karyawanA)]);
    expect(owner).toEqual(admin);
    expect(karyawan).toEqual(admin);
  });
});
