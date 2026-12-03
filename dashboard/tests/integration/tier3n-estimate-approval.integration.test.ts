/**
 * TIER 3N — persetujuan estimasi, tiket Express, dan urutan tahap (migrasi 0107, L-72).
 *
 * Keputusan Pemilik P18.5, P18.15, P18.41 dan P20 (PRD F-02.1, F-03, F-01.7):
 *   - Pengerjaan dan Tunggu part terkunci sampai estimasi Disetujui (kecuali Express);
 *   - Konfirmasi biaya wajib untuk tiket Biasa; Selesai hanya dari Pengerjaan;
 *   - keputusan dicatat dengan stempel SERVER (siapa dan kapan), bisa diganti selama
 *     tiket di Konfirmasi biaya; estimasi yang Disetujui tak bisa diubah;
 *   - Express dipilih saat tiket dibuat, tak bisa diubah, lahir Disetujui;
 *   - pesan penolakan menyebut syaratnya (AFD F-02, F-03).
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0107.sql (PostgreSQL 16 lokal).
 * Berkas ini baru bisa dijalankan setelah proyek Supabase Nuara ada (L-44).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { hasConfig, setupTenants, teardownTenants, type Actor, type TenantCtx } from './helpers';

const d = hasConfig ? describe : describe.skip;

let ctx: TenantCtx;
let seq = 0;

const create = async (actor: Actor, fields: Record<string, unknown> = {}) => {
  seq += 1;
  const { data, error } = await actor.client
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `EST-${ctx.runId}-${seq}`,
      device: 'HP Uji',
      customer_name: 'Pelanggan Uji',
      status: 'diterima',
      ...fields,
    })
    .select('id, estimate_decision, estimate_decided_by_name, estimate_decided_at, is_express')
    .single();
  return { data, error };
};

const update = (actor: Actor, id: string, fields: Record<string, unknown>) =>
  actor.client.from('services').update(fields).eq('id', id).select('id, status, estimate_decision, estimate_decided_by_name, estimate_decided_at');

const mustCreate = async (actor: Actor, fields: Record<string, unknown> = {}) => {
  const { data, error } = await create(actor, fields);
  if (error || !data) throw new Error(`create: ${error?.message}`);
  return data.id as string;
};

d('tier3n — persetujuan estimasi, Express, urutan tahap (0107)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  describe('tiket baru', () => {
    it('Biasa lahir tanpa keputusan walau klien menyodorkan Disetujui', async () => {
      const { data, error } = await create(ctx.adminA, { estimate_decision: 'disetujui' });
      expect(error).toBeNull();
      expect(data?.estimate_decision).toBeNull();
      expect(data?.is_express).toBe(false);
    });

    it('Express lahir Disetujui, atas nama pembuatnya, dengan waktu server, langsung Pengerjaan', async () => {
      const { data, error } = await create(ctx.adminA, { is_express: true, status: 'pengerjaan', estimate_cost: 450000 });
      expect(error).toBeNull();
      expect(data?.estimate_decision).toBe('disetujui');
      expect(data?.estimate_decided_by_name).toBe('Admin A');
      expect(Date.now() - Date.parse(data!.estimate_decided_at as string)).toBeLessThan(60_000);
    });

    it('tahap awal: Biasa hanya Diterima; Express boleh Diterima atau Pengerjaan; selain itu ditolak', async () => {
      for (const fields of [
        { status: 'pengerjaan' },
        { status: 'selesai' },
        { status: 'selesai', is_express: true },
      ]) {
        const { error } = await create(ctx.adminA, fields);
        expect(error?.message).toContain('Tiket baru harus dimulai dari tahap Diterima');
      }
      expect((await create(ctx.adminA, { is_express: true, status: 'diterima' })).error).toBeNull();
    });
  });

  describe('urutan tahap tiket Biasa', () => {
    let id: string;
    beforeAll(async () => {
      id = await mustCreate(ctx.adminA);
    });

    it('Konfirmasi biaya wajib; Selesai hanya dari Pengerjaan', async () => {
      expect((await update(ctx.adminA, id, { status: 'pengerjaan' })).error?.message).toContain(
        'Tiket biasa harus melewati Konfirmasi biaya dan disetujui dulu.',
      );
      expect((await update(ctx.adminA, id, { status: 'selesai' })).error?.message).toContain(
        'Selesai hanya bisa dari tahap Pengerjaan.',
      );
      expect((await update(ctx.adminA, id, { status: 'konfirmasi', estimate_cost: 450000 })).error).toBeNull(); // Diagnosa dilewati
    });

    it('terkunci sampai Disetujui: Pengerjaan dan Tunggu part ditolak dengan syaratnya', async () => {
      for (const status of ['pengerjaan', 'tunggu']) {
        expect((await update(ctx.adminA, id, { status })).error?.message).toContain(
          'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.',
        );
      }
      expect((await update(ctx.adminA, id, { estimate_decision: 'ditolak' })).error).toBeNull();
      expect((await update(ctx.adminA, id, { status: 'pengerjaan' })).error?.message).toContain('Estimasi belum disetujui');
    });

    it('stempel keputusan dari server, bukan dari klien', async () => {
      const { data, error } = await update(ctx.adminA, id, {
        estimate_decision: 'disetujui',
        estimate_decided_by_name: 'Palsu',
        estimate_decided_at: '2000-01-01T00:00:00Z',
      });
      expect(error).toBeNull();
      expect(data?.[0]?.estimate_decided_by_name).toBe('Admin A');
      expect(Date.parse(data![0].estimate_decided_at as string)).toBeGreaterThan(Date.now() - 60_000);
    });

    it('estimasi yang Disetujui terkunci; keputusan tak bisa dihapus', async () => {
      expect((await update(ctx.adminA, id, { estimate_cost: 999 })).error?.message).toContain(
        'Estimasi sudah disetujui. Selisih biaya diisi di biaya final saat Selesai.',
      );
      expect((await update(ctx.adminA, id, { estimate_decision: null })).error?.message).toContain(
        'Keputusan estimasi tidak bisa dihapus.',
      );
    });

    it('setelah Disetujui: Tunggu part, Pengerjaan, Selesai; keputusan tak bisa diubah di luar Konfirmasi biaya', async () => {
      expect((await update(ctx.ownerA, id, { estimate_decision: 'ditolak' })).error).toBeNull(); // masih Konfirmasi biaya
      expect((await update(ctx.ownerA, id, { estimate_decision: 'disetujui' })).data?.[0]?.estimate_decided_by_name).toBe('Owner A');
      expect((await update(ctx.adminA, id, { status: 'tunggu' })).error).toBeNull();
      expect((await update(ctx.adminA, id, { status: 'selesai' })).error?.message).toContain('Selesai hanya bisa dari tahap Pengerjaan.');
      expect((await update(ctx.adminA, id, { status: 'pengerjaan' })).error).toBeNull();
      expect((await update(ctx.adminA, id, { estimate_decision: 'ditolak' })).error?.message).toContain(
        'Keputusan estimasi hanya bisa diubah selama tiket di Konfirmasi biaya.',
      );
      expect((await update(ctx.adminA, id, { status: 'selesai' })).error).toBeNull();
      // Buka lagi dari Selesai adalah mundur tahap sejak 0108. Tiket uji ini tak punya riwayat tahap, jadi tahap sebelumnya
      // menurut riwayat hanya Diterima dan mundur ke Pengerjaan ditolak. Alasan wajib dan mundur sah diuji lengkap di tier3o.
      expect((await update(ctx.adminA, id, { status: 'pengerjaan' })).error?.message).toContain('Mundur hanya satu langkah');
    });
  });

  describe('Express', () => {
    it('Diterima atau Diagnosa langsung ke Pengerjaan tanpa persetujuan lagi; Selesai hanya dari Pengerjaan', async () => {
      const a = await mustCreate(ctx.adminA, { is_express: true, status: 'diterima' });
      expect((await update(ctx.adminA, a, { status: 'selesai' })).error?.message).toContain('Selesai hanya bisa dari tahap Pengerjaan.');
      expect((await update(ctx.adminA, a, { status: 'pengerjaan' })).error).toBeNull();
      expect((await update(ctx.adminA, a, { status: 'selesai' })).error).toBeNull();
    });

    it('jenis tiket tidak bisa diubah, ke arah mana pun', async () => {
      const ex = await mustCreate(ctx.adminA, { is_express: true, status: 'pengerjaan' });
      const regular = await mustCreate(ctx.adminA);
      expect((await update(ctx.adminA, ex, { is_express: false })).error?.message).toContain('Jenis tiket tidak bisa diubah');
      expect((await update(ctx.adminA, regular, { is_express: true })).error?.message).toContain('Jenis tiket tidak bisa diubah');
    });
  });

  describe('Teknisi (L-71b bertemu L-72)', () => {
    it('Teknisi yang ditugaskan menandai keputusan di tiketnya; orang lain ditolak dengan pesan penugasan', async () => {
      const id = await mustCreate(ctx.adminA, {
        technician_id: ctx.karyawanA.membershipId,
        technician_name: 'Karyawan A',
      });
      expect((await update(ctx.karyawanA, id, { status: 'konfirmasi' })).error).toBeNull();
      const { data, error } = await update(ctx.karyawanA, id, { estimate_decision: 'disetujui' });
      expect(error).toBeNull();
      expect(data?.[0]?.estimate_decided_by_name).toBe('Karyawan A');
      expect((await update(ctx.karyawanA, id, { status: 'pengerjaan' })).error).toBeNull();

      const others = await mustCreate(ctx.adminA, { technician_id: ctx.adminA.membershipId, technician_name: 'Admin A', status: 'diterima' });
      expect((await update(ctx.adminA, others, { status: 'konfirmasi' })).error).toBeNull();
      expect((await update(ctx.karyawanA, others, { estimate_decision: 'disetujui' })).error?.message).toContain(
        'Tiket ini ditugaskan ke Admin A.',
      );
    });
  });
});
