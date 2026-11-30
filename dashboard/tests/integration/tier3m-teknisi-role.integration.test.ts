/**
 * TIER 3M — peran Teknisi (`karyawan`) ditegakkan di database (migrasi 0106, L-71b).
 *
 * Keputusan Pemilik P18.3 dan P19: Teknisi tidak membuat tiket, tidak menerima
 * nomor WA pelanggan, dan mengubah hanya tiket yang ditugaskan kepadanya.
 *
 * Yang dijaga berkas ini lewat jalur yang sama dengan browser (PostgREST + JWT):
 *   - nomor WA hanya terbaca Admin dan Pemilik: kolom `services.customer_phone`
 *     selalu kosong, tabel `service_contacts` kosong bagi Teknisi, dan sematan
 *     `service_contacts(phone)` mengembalikan nomor hanya bagi yang berhak;
 *   - Teknisi tidak membuat tiket dan tidak mengisi nomor;
 *   - Teknisi mengubah tiketnya sendiri, tetapi tiket orang lain dan tiket
 *     belum ditugaskan ditolak dengan pesan penugasan (AFD F-02);
 *   - `customers` tertutup bagi Teknisi; setelan toko hanya untuk Pemilik.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0106.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

const PHONE = '081234567890';
let ctx: TenantCtx;
let mine: string; // tiket milik karyawanA
let others: string; // tiket milik admin
let unassigned: string;

const seed = async (no: string, tech: { id: string | null; name: string }) => {
  const { data, error } = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `${no}-${ctx.runId}`,
      device: 'HP Samsung A54',
      customer_name: 'Budi Santoso',
      customer_phone: PHONE,
      status: 'pengerjaan',
      technician_id: tech.id,
      technician_name: tech.name,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed ${no}: ${error?.message}`);
  return data.id as string;
};

d('tier3m — peran Teknisi di database (0106)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
    mine = await seed('TKN-A', { id: ctx.karyawanA.membershipId, name: 'Karyawan A' });
    others = await seed('TKN-B', { id: ctx.adminA.membershipId, name: 'Admin A' });
    unassigned = await seed('TKN-C', { id: null, name: '' });
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  describe('nomor WA', () => {
    it('data tersimpan di tabel khusus; kolom customer_phone kosong (service_role pun)', async () => {
      const { data: row } = await ctx.admin.from('services').select('customer_phone').eq('id', mine).single();
      expect(row?.customer_phone).toBe('');
      const { data: contact } = await ctx.admin.from('service_contacts').select('phone').eq('service_id', mine).single();
      expect(contact?.phone).toBe(PHONE);
    });

    it('Pemilik dan Admin menerima nomor lewat sematan', async () => {
      for (const actor of [ctx.ownerA, ctx.adminA]) {
        const { data, error } = await actor.client
          .from('services')
          .select('id, service_contacts(phone)')
          .eq('id', mine)
          .single();
        expect(error).toBeNull();
        const contact = data?.service_contacts as unknown as { phone: string } | null;
        expect(contact?.phone).toBe(PHONE);
      }
    });

    it('Teknisi menerima tiket dan nama pelanggan, tetapi sematan nomor kosong dan kolom kosong', async () => {
      const { data, error } = await ctx.karyawanA.client
        .from('services')
        .select('id, customer_name, customer_phone, service_contacts(phone)')
        .eq('id', mine)
        .single();
      expect(error).toBeNull();
      expect(data?.customer_name).toBe('Budi Santoso');
      expect(data?.customer_phone).toBe('');
      expect(data?.service_contacts ?? null).toBeNull();
    });

    it('Teknisi tidak membaca service_contacts langsung, dan nomor tak muncul di respons mana pun', async () => {
      const { data } = await ctx.karyawanA.client.from('service_contacts').select('*');
      expect(data ?? []).toHaveLength(0);
      const all = await ctx.karyawanA.client.from('services').select('*').eq('org_id', ctx.orgA);
      expect(JSON.stringify(all.data)).not.toContain(PHONE);
    });

    it('tak seorang pun menulis service_contacts langsung (hanya trigger)', async () => {
      for (const actor of [ctx.ownerA, ctx.adminA, ctx.karyawanA]) {
        const upd = await actor.client.from('service_contacts').update({ phone: '0000' }).eq('service_id', mine).select();
        expect(upd.data ?? []).toHaveLength(0);
        const ins = await actor.client
          .from('service_contacts')
          .insert({ service_id: unassigned, org_id: ctx.orgA, phone: '0000' });
        expect(ins.error).not.toBeNull();
      }
      const { data } = await ctx.admin.from('service_contacts').select('phone').eq('service_id', mine).single();
      expect(data?.phone).toBe(PHONE);
    });

    it('Admin mengubah nomor lewat kolom lama: pindah ke tabel khusus, kolom tetap kosong', async () => {
      const { error } = await ctx.adminA.client.from('services').update({ customer_phone: '081200000001' }).eq('id', unassigned);
      expect(error).toBeNull();
      const { data: contact } = await ctx.admin.from('service_contacts').select('phone').eq('service_id', unassigned).single();
      expect(contact?.phone).toBe('081200000001');
      const { data: row } = await ctx.admin.from('services').select('customer_phone').eq('id', unassigned).single();
      expect(row?.customer_phone).toBe('');
    });

    it('Teknisi mengisi nomor di tiketnya sendiri: ditolak', async () => {
      const { error } = await ctx.karyawanA.client.from('services').update({ customer_phone: '0800' }).eq('id', mine);
      expect(error?.message).toContain('Hanya Admin atau Pemilik yang bisa mengisi nomor WA');
    });
  });

  describe('membuat tiket', () => {
    const row = (no: string) => ({
      org_id: undefined as string | undefined,
      service_no: `${no}-${Date.now().toString(36)}`,
      device: 'HP Uji',
      customer_name: 'Pelanggan Uji',
      status: 'diterima',
    });

    it('Teknisi: ditolak', async () => {
      const { error } = await ctx.karyawanA.client.from('services').insert({ ...row('TKN-X'), org_id: ctx.orgA });
      expect(error?.message).toContain('Hanya Admin atau Pemilik yang bisa membuat tiket');
    });

    it('Admin dan Pemilik: lolos', async () => {
      for (const actor of [ctx.adminA, ctx.ownerA]) {
        const { error } = await actor.client.from('services').insert({ ...row('TKN-Y'), org_id: ctx.orgA });
        expect(error).toBeNull();
      }
    });

    it('Teknisi memanggil RPC klaim garansi: ditolak', async () => {
      const { error } = await ctx.karyawanA.client.rpc('create_warranty_claim', {
        p_org_id: ctx.orgA,
        p_origin_id: mine,
        p_service_no: `KLM-${ctx.runId}`,
        p_complaint: 'Rusak lagi',
        p_by: ctx.karyawanA.membershipId,
        p_by_name: 'Karyawan A',
        p_claimed_items: [{ kind: 'service', name: 'Jasa servis' }],
      });
      expect(error).not.toBeNull();
    });
  });

  describe('mengubah tiket', () => {
    const update = (actor: TenantCtx['karyawanA'], id: string, fields: Record<string, unknown>) =>
      actor.client.from('services').update(fields).eq('id', id).select('id');

    it('Teknisi mengubah tiketnya sendiri', async () => {
      const { data, error } = await update(ctx.karyawanA, mine, { complaint: 'Layar retak', estimate_cost: 450000 });
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });

    it('Teknisi mengubah tiket orang lain: ditolak dengan nama teknisi', async () => {
      const { error } = await update(ctx.karyawanA, others, { complaint: 'x' });
      expect(error?.message).toContain('Tiket ini ditugaskan ke Admin A.');
    });

    it('Teknisi mengubah tiket belum ditugaskan: ditolak', async () => {
      const { error } = await update(ctx.karyawanA, unassigned, { complaint: 'x' });
      expect(error?.message).toContain('Tiket ini belum ditugaskan ke teknisi.');
    });

    it('Teknisi menugaskan ulang tiketnya atau mengganti pelanggannya: ditolak', async () => {
      const reassign = await update(ctx.karyawanA, mine, {
        technician_id: ctx.adminA.membershipId,
        technician_name: 'Admin A',
      });
      expect(reassign.error?.message).toContain('menugaskan teknisi');
      const rename = await update(ctx.karyawanA, mine, { customer_name: 'Orang Lain' });
      expect(rename.error?.message).toContain('mengubah data pelanggan');
    });

    it('upsert seperti klien: ke tiket sendiri lolos, ke tiket orang lain ditolak lewat jalur UPDATE', async () => {
      const ok = await ctx.karyawanA.client.from('services').upsert({
        id: mine,
        org_id: ctx.orgA,
        service_no: `TKN-A-${ctx.runId}`,
        device: 'HP Samsung A54',
        customer_name: 'Budi Santoso',
        customer_phone: '',
        status: 'pengerjaan',
        technician_id: ctx.karyawanA.membershipId,
        technician_name: 'Karyawan A',
      });
      expect(ok.error).toBeNull();
      const denied = await ctx.karyawanA.client.from('services').upsert({
        id: others,
        org_id: ctx.orgA,
        service_no: `TKN-B-${ctx.runId}`,
        device: 'Laptop curian',
        customer_name: 'Budi Santoso',
        status: 'pengerjaan',
        technician_id: ctx.adminA.membershipId,
        technician_name: 'Admin A',
      });
      expect(denied.error?.message).toContain('Tiket ini ditugaskan ke Admin A.');
    });

    it('RPC sparepart (definer) tetap dijaga: tiket sendiri lolos, tiket orang lain ditolak', async () => {
      const own = await ctx.karyawanA.client.rpc('update_service_parts', {
        p_org_id: ctx.orgA,
        p_service_id: mine,
        p_spareparts: [],
      });
      expect(own.error).toBeNull();
      const other = await ctx.karyawanA.client.rpc('update_service_parts', {
        p_org_id: ctx.orgA,
        p_service_id: others,
        p_spareparts: [],
      });
      expect(other.error?.message).toContain('Tiket ini ditugaskan ke Admin A.');
    });

    it('Admin dan Pemilik mengubah tiket mana pun; penugasan Admin membuka tiket bagi Teknisi', async () => {
      expect((await update(ctx.adminA, mine, { complaint: 'Diperiksa Admin' })).error).toBeNull();
      expect((await update(ctx.ownerA, others, { complaint: 'Diperiksa Pemilik' })).error).toBeNull();
      const assign = await update(ctx.adminA, unassigned, {
        technician_id: ctx.karyawanA.membershipId,
        technician_name: 'Karyawan A',
      });
      expect(assign.error).toBeNull();
      expect((await update(ctx.karyawanA, unassigned, { complaint: 'Dikerjakan Teknisi' })).error).toBeNull();
    });
  });

  describe('pelanggan dan setelan toko', () => {
    it('customers: Teknisi tidak membaca dan tidak menulis; Admin membaca dan menulis', async () => {
      const { data: seeded } = await ctx.admin
        .from('customers')
        .insert({ org_id: ctx.orgA, name: 'Pelanggan Tim', phone: '081299990000' })
        .select('id')
        .single();
      const staff = await ctx.karyawanA.client.from('customers').select('id').eq('id', seeded!.id);
      expect(staff.data ?? []).toHaveLength(0);
      const write = await ctx.karyawanA.client.from('customers').insert({ org_id: ctx.orgA, name: 'Baru', phone: '0899' });
      expect(write.error).not.toBeNull();
      const adm = await ctx.adminA.client.from('customers').select('id').eq('id', seeded!.id);
      expect(adm.data).toHaveLength(1);
    });

    it('sync_customer_to_services: Teknisi Forbidden, Admin lolos', async () => {
      const { data: c } = await ctx.admin
        .from('customers')
        .insert({ org_id: ctx.orgA, name: 'Sinkron', phone: '081288887777' })
        .select('id')
        .single();
      const denied = await ctx.karyawanA.client.rpc('sync_customer_to_services', { p_org_id: ctx.orgA, p_customer_id: c!.id });
      expect(denied.error?.message).toContain('Forbidden');
      const ok = await ctx.adminA.client.rpc('sync_customer_to_services', { p_org_id: ctx.orgA, p_customer_id: c!.id });
      expect(ok.error).toBeNull();
    });

    it('setelan toko: Admin tidak mengubah baris, Pemilik mengubah', async () => {
      const name = `OrgA-${ctx.runId}`;
      await ctx.adminA.client.from('organizations').update({ name: 'Diganti Admin' }).eq('id', ctx.orgA);
      const { data: still } = await ctx.admin.from('organizations').select('name').eq('id', ctx.orgA).single();
      expect(still?.name).toBe(name);
      const { error } = await ctx.ownerA.client.from('organizations').update({ name: `${name}-ok` }).eq('id', ctx.orgA);
      expect(error).toBeNull();
      const { data: changed } = await ctx.admin.from('organizations').select('name').eq('id', ctx.orgA).single();
      expect(changed?.name).toBe(`${name}-ok`);
    });
  });
});
