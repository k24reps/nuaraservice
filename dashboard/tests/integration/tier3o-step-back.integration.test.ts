/**
 * TIER 3O — mundur tahap satu langkah (migrasi 0108, L-72b).
 *
 * Keputusan Pemilik P18.16 dan P21 (PRD F-02.4):
 *   - hanya Admin dan Pemilik, satu langkah, ke tahap terdekat yang pernah dilalui tiket;
 *   - alasan wajib (kolom `reason` pada entri riwayat terakhir);
 *   - unit yang sudah diambil tidak bisa dimundurkan;
 *   - mundur sampai Konfirmasi biaya atau sebelumnya menghapus keputusan estimasi
 *     tiket Biasa; tiket Express tidak kehilangan persetujuan lisannya;
 *   - Teknisi tidak punya "buka lagi" dari Selesai.
 *
 * Padanan tanpa Supabase: scripts/simulasi/uji-0108.sql (PostgreSQL 16 lokal).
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
  note: reason ? `Dimundurkan: ${reason}` : status,
  internal: !!reason,
  ...(reason ? { reason } : {}),
});

/** Tiket dengan riwayat yang diberikan, dibuat service_role supaya tahap awalnya bebas. */
const seed = async (status: string, stages: string[], extra: Record<string, unknown> = {}) => {
  seq += 1;
  const { data, error } = await ctx.admin
    .from('services')
    .insert({
      org_id: ctx.orgA,
      service_no: `MDR-${ctx.runId}-${seq}`,
      device: 'HP Uji',
      customer_name: 'Pelanggan Uji',
      status,
      history: stages.map((s) => entry(s)),
      ...extra,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`seed: ${error?.message}`);
  return data.id as string;
};

const stepBack = async (actor: Actor, id: string, to: string, reason: string | null) => {
  const { data: row } = await ctx.admin.from('services').select('history').eq('id', id).single();
  return actor.client
    .from('services')
    .update({ status: to, history: [...((row?.history as unknown[]) ?? []), entry(to, reason ?? undefined)] })
    .eq('id', id)
    .select('id, status, estimate_decision, estimate_decided_by_name');
};

d('tier3o — mundur tahap (0108)', () => {
  beforeAll(async () => {
    ctx = await setupTenants();
  }, 120_000);

  afterAll(async () => {
    if (ctx) await teardownTenants(ctx);
  }, 120_000);

  it('Admin dan Pemilik memundurkan satu langkah dengan alasan; riwayat memuat alasan', async () => {
    const id = await seed('selesai', ['diterima', 'konfirmasi', 'pengerjaan', 'selesai'], { estimate_decision: 'disetujui' });
    const { data, error } = await stepBack(ctx.adminA, id, 'pengerjaan', 'Salah tandai selesai');
    expect(error).toBeNull();
    expect(data?.[0]?.status).toBe('pengerjaan');
    // Mundur dari Selesai ke Pengerjaan: keputusan tetap.
    expect(data?.[0]?.estimate_decision).toBe('disetujui');
    const { data: row } = await ctx.admin.from('services').select('history').eq('id', id).single();
    expect((row?.history as { reason?: string }[]).at(-1)?.reason).toBe('Salah tandai selesai');
    expect((await stepBack(ctx.ownerA, id, 'konfirmasi', 'Harga naik')).error).toBeNull();
  });

  it('Teknisi tidak bisa memundurkan, termasuk "buka lagi" dari Selesai', async () => {
    const id = await seed('selesai', ['diterima', 'pengerjaan', 'selesai'], {
      technician_id: ctx.karyawanA.membershipId,
      technician_name: 'Karyawan A',
    });
    expect((await stepBack(ctx.karyawanA, id, 'pengerjaan', 'Salah tandai')).error?.message).toContain(
      'Hanya Admin atau Pemilik yang bisa memundurkan tahap.',
    );
  });

  it('hanya satu langkah, ke tahap sebelumnya menurut riwayat', async () => {
    const id = await seed('pengerjaan', ['diterima', 'konfirmasi', 'tunggu', 'pengerjaan'], { estimate_decision: 'disetujui' });
    expect((await stepBack(ctx.adminA, id, 'konfirmasi', 'x')).error?.message).toContain('Mundur hanya satu langkah, ke Tunggu Sparepart.');
    expect((await stepBack(ctx.adminA, id, 'diterima', 'x')).error?.message).toContain('Mundur hanya satu langkah, ke Tunggu Sparepart.');
    // Diagnosa tak pernah dilalui: dari Konfirmasi biaya kembali ke Diterima.
    const skip = await seed('konfirmasi', ['diterima', 'konfirmasi']);
    expect((await stepBack(ctx.adminA, skip, 'diagnosa', 'x')).error?.message).toContain('Mundur hanya satu langkah, ke Diterima.');
    expect((await stepBack(ctx.adminA, skip, 'diterima', 'x')).error).toBeNull();
  });

  it('alasan wajib: kosong atau tanpa entri riwayat baru ditolak', async () => {
    const id = await seed('selesai', ['diterima', 'pengerjaan', 'selesai']);
    for (const reason of [null, '   ']) {
      expect((await stepBack(ctx.adminA, id, 'pengerjaan', reason)).error?.message).toContain('Isi alasan memundurkan tahap.');
    }
    const bare = await ctx.adminA.client.from('services').update({ status: 'pengerjaan' }).eq('id', id);
    expect(bare.error?.message).toContain('Isi alasan memundurkan tahap.');
  });

  it('unit yang sudah diambil tidak bisa dimundurkan', async () => {
    const id = await seed('selesai', ['diterima', 'pengerjaan', 'selesai'], { picked_up: true });
    expect((await stepBack(ctx.adminA, id, 'pengerjaan', 'x')).error?.message).toContain('Tiket yang sudah diambil tidak bisa dimundurkan.');
  });

  it('mundur sampai Konfirmasi biaya menghapus keputusan tiket Biasa; Express tetap Disetujui', async () => {
    const regular = await seed('pengerjaan', ['diterima', 'konfirmasi', 'pengerjaan'], {
      estimate_decision: 'disetujui',
      estimate_decided_by_name: 'Admin A',
      estimate_decided_at: new Date().toISOString(),
    });
    const cleared = await stepBack(ctx.adminA, regular, 'konfirmasi', 'Harga naik, pelanggan setuju ulang');
    expect(cleared.error).toBeNull();
    expect(cleared.data?.[0]?.estimate_decision).toBeNull();
    expect(cleared.data?.[0]?.estimate_decided_by_name).toBe('');
    // Terkunci lagi sampai disetujui.
    const locked = await ctx.adminA.client.from('services').update({ status: 'pengerjaan' }).eq('id', regular);
    expect(locked.error?.message).toContain('Estimasi belum disetujui pelanggan.');

    const express = await seed('pengerjaan', ['diterima', 'pengerjaan'], { is_express: true });
    const kept = await stepBack(ctx.adminA, express, 'diterima', 'Pelanggan belum jadi menunggu');
    expect(kept.error).toBeNull();
    expect(kept.data?.[0]?.estimate_decision).toBe('disetujui');
  });

  it('Lunas dan Dibatalkan tidak bisa dimundurkan', async () => {
    for (const status of ['lunas', 'batal']) {
      const id = await seed(status, ['diterima', 'pengerjaan', 'selesai', status]);
      const { error } = await stepBack(ctx.adminA, id, 'pengerjaan', 'x');
      expect(error, status).not.toBeNull();
    }
  });
});
