/**
 * TIER 3Y: perbaikan hasil audit 2 Des 2026 (migrasi 0118, L-83).
 *
 * Yang dibuktikan di sini dan TIDAK bisa dibuktikan simulasi PostgreSQL lokal: jalur PostgREST yang
 * sungguhan. Upsert `supabase-js` (`.upsert()`, INSERT ... ON CONFLICT) atas tiket lama, RPC lewat POST,
 * dan hak eksekusi bawaan Supabase untuk `anon`/`authenticated` (fm_log, track_service).
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0118.sql (65 pemeriksaan) dan uji keadaan akhir
 * scripts/simulasi/jalankan-akhir.sh. Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, makeAnon, resetTrackRateLimit, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let wallet: string;
const today = () => new Date().toISOString().slice(0, 10);

async function ticket(fields: Record<string, unknown>): Promise<Record<string, unknown>> {
  const no = `U18-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const { data, error } = await ctx.admin
    .from('services')
    .insert({ org_id: ctx.orgA, service_no: no, device: 'HP A54', customer_name: 'Pak Budi', ...fields })
    .select('*')
    .single();
  if (error || !data) throw new Error(`tiket uji: ${error?.message}`);
  return data as Record<string, unknown>;
}

d('tier3y: perbaikan hasil audit (0118)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
    await resetTrackRateLimit(ctx.admin);
    const w = await ctx.admin.from('wallets').insert({ org_id: ctx.orgA, name: 'Kas Laci', balance: 300000 }).select('id').single();
    if (w.error || !w.data) throw new Error(`akun uji: ${w.error?.message}`);
    wallet = w.data.id as string;
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('upsert baris penuh tiket lama di Pengerjaan lolos, keputusan estimasi tetap', async () => {
    const t = await ticket({ status: 'pengerjaan', estimate_decision: 'disetujui', estimate_decided_by_name: 'Sari' });
    const { service_contacts: _embed, ...row } = { ...t, accessories: 'charger' } as Record<string, unknown>;
    const up = await ctx.adminA.client.from('services').upsert(row).select('accessories, estimate_decision').single();
    expect(up.error).toBeNull();
    expect(up.data?.accessories).toBe('charger');
    expect(up.data?.estimate_decision).toBe('disetujui');
  });

  it('tiket baru dari klien lahir tanpa diskon, stempel diskon, DP, dan tanda ambil', async () => {
    const no = `U18N-${Date.now().toString(36)}`;
    const ins = await ctx.adminA.client
      .from('services')
      .insert({
        org_id: ctx.orgA, service_no: no, device: 'HP', customer_name: 'Uji', status: 'diterima',
        discount: 999999, discount_by_name: 'Pemilik (palsu)', down_payment: 500000, picked_up: true,
      })
      .select('discount, discount_by_name, down_payment, picked_up')
      .single();
    expect(ins.error).toBeNull();
    expect(Number(ins.data?.discount)).toBe(0);
    expect(ins.data?.discount_by_name).toBe('');
    expect(Number(ins.data?.down_payment)).toBe(0);
    expect(ins.data?.picked_up).toBe(false);
  });

  it('laba per kategori hanya Pemilik; piutang ditolak bagi Teknisi', async () => {
    const args = { p_org_id: ctx.orgA, p_from: `${today()}T00:00:00+07:00`, p_to: `${today()}T23:59:59+07:00`, p_outlet_id: null };
    expect((await ctx.ownerA.client.rpc('category_profit', args)).error).toBeNull();
    expect((await ctx.adminA.client.rpc('category_profit', args)).error?.message).toContain('Laba per kategori hanya untuk Pemilik.');
    expect((await ctx.karyawanA.client.rpc('service_receivables', { p_org_id: ctx.orgA })).error?.message).toContain('Hanya Admin atau Pemilik.');
    expect((await ctx.adminA.client.rpc('service_receivables', { p_org_id: ctx.orgA })).error).toBeNull();
  });

  it('ringkasan servis: Teknisi menerima nilai Lunas 0', async () => {
    await ticket({ status: 'lunas', final_cost: 450000, picked_up: true, picked_up_at: new Date().toISOString() });
    const args = { p_org_id: ctx.orgA, p_outlet_id: null, p_from: `${today()}T00:00:00+07:00`, p_to: `${today()}T23:59:59+07:00` };
    const tek = await ctx.karyawanA.client.rpc('service_summary', args);
    expect(tek.error).toBeNull();
    expect(Number((tek.data as { lunas_value: number }).lunas_value)).toBe(0);
  });

  it('alamat nomor urut dan fm_log tertutup bagi anon dan staf; kode lacak tetap jalan', async () => {
    const anon = makeAnon();
    expect((await anon.rpc('track_service', { p_org_id: ctx.orgA, p_service_no: ctx.serviceANo })).error).not.toBeNull();
    expect((await ctx.adminA.client.rpc('track_service', { p_org_id: ctx.orgA, p_service_no: ctx.serviceANo })).error).not.toBeNull();
    const log = { p_org_id: ctx.orgA, p_action: 'service.delete', p_entity_type: 'service', p_entity_id: 'x', p_label: 'palsu', p_meta: {}, p_outlet_id: null };
    expect((await anon.rpc('fm_log', log)).error).not.toBeNull();
    expect((await ctx.adminA.client.rpc('fm_log', log)).error).not.toBeNull();
    expect((await anon.rpc('track_service_by_code', { p_code: 'ABCDEFGHJK' })).error).toBeNull();
  });

  it('saldo akun dan catatan uang tak bisa ditulis langsung; lewat RPC tetap jalan', async () => {
    const set = await ctx.adminA.client.from('wallets').update({ balance: -500000 }).eq('id', wallet);
    expect(set.error?.message).toContain('Saldo akun hanya berubah lewat transaksi');
    const ren = await ctx.adminA.client.from('wallets').update({ name: 'Laci Depan' }).eq('id', wallet);
    expect(ren.error).toBeNull();
    const exp = await ctx.adminA.client.from('expenses').insert({
      org_id: ctx.orgA, date: today(), category: 'Lainnya', amount: 500000, wallet_id: wallet, description: 'langsung',
    });
    expect(exp.error?.message).toContain('Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan.');
    const rpc = await ctx.adminA.client.rpc('record_finance_entry', {
      p_org_id: ctx.orgA, p_kind: 'income', p_date: today(), p_category: 'Lainnya', p_amount: 50000, p_wallet_id: wallet, p_description: 'uji',
    });
    expect(rpc.error).toBeNull();
    const pecahan = await ctx.adminA.client.rpc('record_finance_entry', {
      p_org_id: ctx.orgA, p_kind: 'income', p_date: today(), p_category: 'Lainnya', p_amount: 50000.5, p_wallet_id: wallet, p_description: 'pecahan',
    });
    expect(pecahan.error?.message).toContain('rupiah');
  });

  it('absen langsung oleh staf: hanya hari ini, jam dari server', async () => {
    const kemarin = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const old = await ctx.karyawanA.client.from('attendance').insert({
      org_id: ctx.orgA, employee_id: ctx.karyawanA.membershipId, employee_name: 'Karyawan A', date: kemarin, status: 'hadir', check_in: '09:00',
    });
    expect(old.error?.message).toContain('Absen hanya untuk hari ini.');
  });

  it('cari tiket dari nomor lokal menemukan nomor 628 (RPC POST)', async () => {
    const t = await ticket({ status: 'diterima' });
    expect((await ctx.adminA.client.from('services').update({ customer_phone: '6281377788899' }).eq('id', t.id as string)).error).toBeNull();
    const found = await ctx.adminA.client.rpc('service_ids_by_phone', { p_org_id: ctx.orgA, p_query: '0813 7778' });
    expect(found.error).toBeNull();
    expect(found.data as unknown as string[]).toContain(t.id);
    const tek = await ctx.karyawanA.client.rpc('service_ids_by_phone', { p_org_id: ctx.orgA, p_query: '0813 7778' });
    expect(tek.data ?? []).toHaveLength(0);
  });
});
