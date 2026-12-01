/**
 * TIER 3U: isi publik halaman lacak, masa aktif link, kelengkapan, dan titik rute (migrasi 0114, L-77).
 *
 * Keputusan Pemilik P18.8, P18.11, P27 (PRD F-04): riwayat yang dikirim ke pengunjung tanpa akun hanya
 * memuat tahap dan waktu (tanpa catatan penanganan, alasan batal, biaya cek, DP, atau nama staf); link
 * mati menurut aturan masa aktif; link yang mati dijawab sama dengan kode tak terdaftar.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0114.sql (PostgreSQL 16 lokal). Berkas ini baru bisa
 * dijalankan setelah proyek Supabase Nuara ada (L-44). Batas 30 permintaan per menit per IP berlaku
 * untuk `track_service_by_code`; berkas ini memakai sekitar 12 panggilan.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, makeAnon, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

interface Row {
  service_no: string | null;
  device: string | null;
  status: string | null;
  org_name: string | null;
  org_phone: string | null;
  public_history: { status: string; at: string; note?: string }[] | null;
  active: boolean;
  accessories: string | null;
  org_privacy_notice: string | null;
}

let ctx: TenantCtx;
let seq = 0;
const first = <T,>(data: unknown): T | undefined => (Array.isArray(data) ? data[0] : data) as T | undefined;

/** Pukul 12.00 WIB pada hari ini dikurangi n hari. */
const noonWib = (daysAgo: number): string => {
  const wib = new Date(Date.now() + 7 * 3_600_000);
  const ymd = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate() - daysAgo)).toISOString().slice(0, 10);
  return `${ymd}T05:00:00.000Z`;
};

const h = (status: string, byName: string, note: string, extra: Record<string, unknown> = {}) => ({
  at: noonWib(5),
  status,
  by: 'uji',
  byName,
  note,
  internal: false,
  ...extra,
});

/** Tiket baru lewat service_role, lalu kodenya lewat RPC anggota toko. */
async function ticket(over: Record<string, unknown>): Promise<{ id: string; no: string; code: string }> {
  seq += 1;
  const no = `PUB-${ctx.runId}-${seq}`;
  const ins = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: no,
      device: 'Laptop ASUS A409',
      category: 'Laptop',
      customer_name: 'Rahasia Pelanggan',
      customer_phone: '081200000000',
      status: 'selesai',
      accessories: 'Charger, tas',
      history: [],
      ...over,
    })
    .select('id')
    .single();
  if (ins.error || !ins.data) throw new Error(`tiket uji gagal dibuat: ${ins.error?.message}`);
  const id = ins.data.id as string;
  const meta = await ctx.ownerA.client.rpc('service_tracking_meta', { p_org_id: ctx.orgA, p_service_id: id });
  const code = first<{ track_code: string }>(meta.data)?.track_code;
  if (!code) throw new Error('kode lacak tidak terbit');
  return { id, no, code };
}

const lookup = async (code: string): Promise<Row | undefined> => {
  const r = await makeAnon().rpc('track_service_by_code', { p_code: code });
  expect(r.error, code).toBeNull();
  return first<Row>(r.data);
};

d('tier3u: isi publik halaman lacak (0114)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('riwayat publik hanya tahap dan waktu; catatan, nama staf, refund, dan entri internal tak keluar', async () => {
    const t = await ticket({
      history: [
        h('diterima', 'Sari Dewi', 'Unit diterima', { terms: { version: '2026-01-01', extra: 'Bawa nota' } }),
        h('edit', 'Sari Dewi', 'Klaim garansi dibuka -> NS-0099'),
        h('pengerjaan', 'Rizal Pratama', 'Ganti SSD 256GB, install ulang Windows'),
        h('edit', 'Sari Dewi', 'Dimundurkan dari selesai ke pengerjaan: salah tahap', { internal: true, reason: 'salah tahap' }),
        h('selesai', 'Rizal Pratama', 'Ganti SSD 256GB · Part terpakai: SSD'),
      ],
    });
    const row = await lookup(t.code);
    expect(row?.active).toBe(true);
    expect(row?.service_no).toBe(t.no);
    expect(row?.public_history?.map((e) => e.status)).toEqual(['diterima', 'pengerjaan', 'selesai']);
    const json = JSON.stringify(row?.public_history);
    expect(json).not.toMatch(/SSD|Rizal|Sari|Klaim garansi|salah tahap|byName|refund|internal/);
    expect(json).toContain('Bawa nota');
    expect(JSON.stringify(row)).not.toMatch(/Rahasia Pelanggan|081200000000/);
  });

  it('tiket batal: tahap dan waktu tampil; alasan, biaya cek, dan jumlah DP tidak', async () => {
    const t = await ticket({
      status: 'batal',
      history: [h('batal', 'Sari Dewi', 'Pelanggan tidak jadi, biaya cek Rp50.000 ditahan', { refund: 50000 })],
    });
    const row = await lookup(t.code);
    expect(row?.active).toBe(true);
    expect(JSON.stringify(row?.public_history)).toContain('batal');
    expect(JSON.stringify(row?.public_history)).not.toMatch(/biaya cek|50000|refund|Sari/);
  });

  it('kelengkapan dan teks privasi ikut; teks privasi dipangkas', async () => {
    const org = await ctx.admin.from('organizations').select('settings').eq('id', ctx.orgA).single();
    const settings = { ...((org.data?.settings as Record<string, unknown>) ?? {}), privacyNotice: '  Data dipakai untuk servis saja.  ' };
    expect((await ctx.admin.from('organizations').update({ settings }).eq('id', ctx.orgA)).error).toBeNull();
    const t = await ticket({ history: [h('diterima', 'Sari Dewi', 'Unit diterima')] });
    const row = await lookup(t.code);
    expect(row?.accessories).toBe('Charger, tas');
    expect(row?.org_privacy_notice).toBe('Data dipakai untuk servis saja.');
  });

  it('masa aktif: Diambil 30 hari lalu masih aktif, 31 hari lalu tidak (tanpa garansi)', async () => {
    const live = await ticket({ picked_up: true, picked_up_at: noonWib(30) });
    expect((await lookup(live.code))?.active).toBe(true);
    const dead = await ticket({ picked_up: true, picked_up_at: noonWib(31) });
    const row = await lookup(dead.code);
    expect(row?.active).toBe(false);
    expect(row?.service_no).toBeNull();
    expect(row?.device).toBeNull();
    expect(row?.public_history).toBeNull();
  });

  it('garansi habis sebelum Diambil: 30 hari dihitung dari Diambil (P27.3)', async () => {
    const ymd = (n: number) => noonWib(n).slice(0, 10);
    const t = await ticket({ picked_up: true, picked_up_at: noonWib(10), warranty_service_until: ymd(60) });
    expect((await lookup(t.code))?.active).toBe(true);
  });

  it('Dibatalkan: 30 hari sejak batal, juga bila unit dikembalikan belakangan', async () => {
    const live = await ticket({ status: 'batal', history: [h('batal', 'S', 'x', { at: noonWib(30) })] });
    expect((await lookup(live.code))?.active).toBe(true);
    const dead = await ticket({
      status: 'batal',
      picked_up: true,
      picked_up_at: noonWib(5),
      history: [h('batal', 'S', 'x', { at: noonWib(40) })],
    });
    expect((await lookup(dead.code))?.active).toBe(false);
  });

  it('alamat nomor (nota lama) memakai bentuk yang sama: tiket mati dijawab tanpa data tiket', async () => {
    const dead = await ticket({ picked_up: true, picked_up_at: noonWib(45) });
    const r = await makeAnon().rpc('track_service', { p_org_id: ctx.orgA, p_service_no: dead.no });
    expect(r.error).toBeNull();
    const row = first<Row>(r.data);
    expect(row?.active).toBe(false);
    expect(row?.service_no).toBeNull();
    const none = await makeAnon().rpc('track_service', { p_org_id: ctx.orgA, p_service_no: 'TIDAK-ADA' });
    expect(none.data ?? []).toHaveLength(0);
  });

  it('tiket terhapus dijawab seperti kode tak terdaftar', async () => {
    const t = await ticket({});
    expect((await ctx.admin.from('services').update({ deleted_at: new Date().toISOString() }).eq('id', t.id)).error).toBeNull();
    const row = await lookup(t.code);
    expect(row?.active ?? false).toBe(false);
    expect(row?.service_no ?? null).toBeNull();
  });

  it('pembentuk hasil internal tertutup bagi klien', async () => {
    const t = await ticket({});
    const anon = await makeAnon().rpc('track_public_row', { p_org_id: ctx.orgA, p_service_id: t.id });
    expect(anon.error, 'anon memanggil pembentuk hasil').not.toBeNull();
    const member = await ctx.ownerA.client.rpc('track_public_row', { p_org_id: ctx.orgA, p_service_id: t.id });
    expect(member.error, 'anggota toko memanggil pembentuk hasil').not.toBeNull();
  });
});
