/**
 * TIER 3R — serah dengan sisa tagihan (migrasi 0111, L-74b).
 *
 * Keputusan Pemilik P23.4 (PRD F-07.5): Admin atau Pemilik boleh menyerahkan unit tiket
 * Selesai yang masih punya sisa tagihan, dengan alasan wajib yang tercatat; tanpa antre izin.
 *   - sisa nol, tiket Lunas, dan tiket Dibatalkan tidak butuh alasan;
 *   - alasan = kolom `reason` pada entri riwayat terakhir yang baru ditambahkan.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0111.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type Actor, type TenantCtx } from './helpers';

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

/** Bu Rina: Selesai, biaya final Rp450.000, DP Rp100.000, sisa Rp350.000. */
const seed = async (over: Record<string, unknown> = {}) => {
  seq += 1;
  const { data, error } = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `SRH-${ctx.runId}-${seq}`,
      device: 'Laptop Bu Rina',
      customer_name: 'Rina',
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

/** Serah seperti aplikasi: tanda ambil + entri riwayat; `reason` hanya pada entri terakhir bila ada. */
const handOver = async (actor: Actor, id: string, reason?: string) => {
  const { data: row } = await ctx.admin.from('services').select('history').eq('id', id).single();
  const history = [...((row?.history as unknown[]) ?? []), entry('edit')];
  if (reason !== undefined) history.push(entry('edit', reason));
  return actor.client.from('services').update({ picked_up: true, history }).eq('id', id).select('id, picked_up');
};

d('tier3r — serah dengan sisa tagihan (0111)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('tanpa alasan atau dengan alasan kosong ditolak; dengan alasan diterima', async () => {
    const id = await seed();
    expect((await handOver(ctx.adminA, id)).error?.message).toContain('Isi alasan serah dengan sisa tagihan.');
    expect((await handOver(ctx.adminA, id, '   ')).error?.message).toContain('Isi alasan serah dengan sisa tagihan.');
    const ok = await handOver(ctx.adminA, id, 'langganan, bayar besok');
    expect(ok.error).toBeNull();
    expect(ok.data?.[0]?.picked_up).toBe(true);
  });

  it('Pemilik juga butuh alasan', async () => {
    const id = await seed();
    expect((await handOver(ctx.ownerA, id)).error?.message).toContain('Isi alasan serah dengan sisa tagihan.');
    expect((await handOver(ctx.ownerA, id, 'Pemilik mengizinkan lisan')).error).toBeNull();
  });

  it('sisa nol (DP, diskon), tiket Lunas, dan tiket Dibatalkan tidak butuh alasan', async () => {
    const paid = await seed({ down_payment: 450_000 });
    expect((await handOver(ctx.adminA, paid)).error).toBeNull();
    const discounted = await seed({ discount: 350_000 });
    expect((await handOver(ctx.adminA, discounted)).error).toBeNull();
    const lunas = await seed({ status: 'lunas' });
    expect((await handOver(ctx.adminA, lunas)).error).toBeNull();
    const batal = await seed({ status: 'batal', final_cost: 0, down_payment: 50_000 });
    expect((await handOver(ctx.adminA, batal)).error).toBeNull();
  });

  it('membatalkan tanda ambil tidak butuh alasan', async () => {
    const id = await seed();
    expect((await handOver(ctx.adminA, id, 'bayar besok')).error).toBeNull();
    const undo = await ctx.adminA.client.from('services').update({ picked_up: false }).eq('id', id);
    expect(undo.error).toBeNull();
  });
});
