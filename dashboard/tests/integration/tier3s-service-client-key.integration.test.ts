/**
 * TIER 3S — penanda form tiket baru (migrasi 0112, L-75).
 *
 * Keputusan Pemilik P18.40 (PRD F-01.11): "Coba lagi" saat koneksi putus tidak boleh membuat tiket
 * ganda. Satu form membawa satu `client_key`; server menolak yang kembar di toko yang sama dan
 * penanda tak bisa diubah dari klien.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0112.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;

/** Tiket baru seperti yang ditulis form: status Diterima, riwayat Diterima, dengan/ tanpa penanda. */
const newTicket = (clientKey: string | null) => {
  seq += 1;
  return ctx.adminA.client
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `KEY-${ctx.runId}-${seq}`,
      device: 'Laptop Bu Rina',
      customer_name: 'Rina',
      status: 'diterima',
      client_key: clientKey,
      history: [{ at: new Date().toISOString(), status: 'diterima', by: '', byName: 'Uji', note: 'Unit diterima', internal: false }],
    })
    .select('id, client_key');
};

d('tier3s — penanda form tiket baru (0112)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('simpan kedua dengan penanda yang sama ditolak server; hanya satu tiket', async () => {
    const key = `form-${ctx.runId}-0001`;
    const first = await newTicket(key);
    expect(first.error).toBeNull();
    const second = await newTicket(key);
    expect(second.error?.code).toBe('23505');
    expect(second.error?.message).toContain('uq_services_client_key');
    const { count } = await ctx.admin.from('services').select('id', { count: 'exact', head: true }).eq('org_id', ctx.orgA).eq('client_key', key);
    expect(count).toBe(1);
  });

  it('penanda lain dan tiket tanpa penanda tidak saling bentrok', async () => {
    expect((await newTicket(`form-${ctx.runId}-0002`)).error).toBeNull();
    expect((await newTicket(null)).error).toBeNull();
    expect((await newTicket(null)).error).toBeNull();
  });

  it('penanda terlalu pendek ditolak', async () => {
    const { error } = await newTicket('pendek');
    expect(error?.message).toContain('services_client_key_len');
  });

  it('klien tidak bisa mengubah atau mengosongkan penanda tiket yang sudah ada', async () => {
    const key = `form-${ctx.runId}-0003`;
    const made = await newTicket(key);
    const id = made.data?.[0]?.id as string;
    const changed = await ctx.adminA.client.from('services').update({ client_key: `form-${ctx.runId}-9999` }).eq('id', id).select('client_key');
    expect(changed.error).toBeNull();
    expect(changed.data?.[0]?.client_key).toBe(key);
    const cleared = await ctx.adminA.client.from('services').update({ client_key: null }).eq('id', id).select('client_key');
    expect(cleared.data?.[0]?.client_key).toBe(key);
  });
});
