/**
 * TIER 3T — penanda "link tracking terkirim" (migrasi 0113, L-76).
 *
 * Keputusan Pemilik P18.9 dan P26.1 (PRD F-05.4): tiket yang pesan Diterima-nya belum dikirim lewat
 * aplikasi diberi penanda "Link belum dikirim". `link_sent_at` hanya diisi Admin atau Pemilik, satu
 * kali, dengan waktu dari server; tiket baru dari klien selalu mulai kosong.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0113.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;
const entry = (note: string, internal = false) => ({
  at: new Date().toISOString(),
  status: 'diterima',
  by: '',
  byName: 'Uji',
  note,
  internal,
});

/** Tiket baru seperti yang ditulis form: dari klien Admin, dengan atau tanpa klaim "sudah dikirim". */
const newTicket = (over: Record<string, unknown> = {}) => {
  seq += 1;
  return ctx.adminA.client
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `LNK-${ctx.runId}-${seq}`,
      device: 'Laptop Bu Rina',
      customer_name: 'Rina',
      status: 'diterima',
      history: [entry('Unit diterima')],
      ...over,
    })
    .select('id, link_sent_at');
};

d('tier3t — penanda link terkirim (0113)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('tiket baru dari klien mulai tanpa penanda, walau klien menyatakan sudah dikirim', async () => {
    const plain = await newTicket();
    expect(plain.error).toBeNull();
    expect(plain.data?.[0]?.link_sent_at).toBeNull();
    const claimed = await newTicket({ link_sent_at: new Date().toISOString() });
    expect(claimed.error).toBeNull();
    expect(claimed.data?.[0]?.link_sent_at).toBeNull();
  });

  it('Admin mencatat pesan Diterima: waktu dari server, bukan dari klien', async () => {
    const id = (await newTicket()).data?.[0]?.id as string;
    const { data, error } = await ctx.adminA.client
      .from('services')
      .update({ link_sent_at: '2000-01-01T00:00:00.000Z' })
      .eq('id', id)
      .select('link_sent_at');
    expect(error).toBeNull();
    const at = Date.parse(data?.[0]?.link_sent_at as string);
    expect(Math.abs(Date.now() - at)).toBeLessThan(60_000);
  });

  it('sekali tercatat tak berubah dan tak bisa dikosongkan', async () => {
    const id = (await newTicket()).data?.[0]?.id as string;
    const first = await ctx.adminA.client.from('services').update({ link_sent_at: new Date().toISOString() }).eq('id', id).select('link_sent_at');
    const stamp = first.data?.[0]?.link_sent_at;
    expect(stamp).toBeTruthy();
    const changed = await ctx.adminA.client.from('services').update({ link_sent_at: '2001-01-01T00:00:00.000Z' }).eq('id', id).select('link_sent_at');
    expect(changed.data?.[0]?.link_sent_at).toBe(stamp);
    const cleared = await ctx.adminA.client.from('services').update({ link_sent_at: null }).eq('id', id).select('link_sent_at');
    expect(cleared.data?.[0]?.link_sent_at).toBe(stamp);
  });

  it('Teknisi tidak bisa mencatat pengiriman, walau di tiketnya sendiri', async () => {
    const own = await newTicket({ technician_id: ctx.karyawanA.membershipId, technician_name: 'Karyawan A' });
    const id = own.data?.[0]?.id as string;
    const { error } = await ctx.karyawanA.client.from('services').update({ link_sent_at: new Date().toISOString() }).eq('id', id);
    expect(error?.message).toContain('Hanya Admin atau Pemilik yang bisa mencatat pengiriman link.');
  });
});
