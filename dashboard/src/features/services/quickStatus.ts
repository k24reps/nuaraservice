import { repository } from '@/data';
import { saveServiceParts } from '@/data/serviceParts';
import type { Service, ServiceStatus } from '@/data/types';
import { logActivity } from '@/lib/activity';
import { STATUS_LABELS, canDecideEstimate, computeStockDeduction } from '@/lib/business/services';

/** Tiket berubah di perangkat lain sejak halaman memuatnya; angka di layar tak lagi berlaku. */
export class StaleTicketError extends Error {}

export interface QuickActor {
  id: string;
  name: string;
}

export interface MoveOptions {
  actor: QuickActor | null;
  /** Diisi bila perpindahan ini sekaligus mencatat persetujuan pelanggan (catatan riwayat internal). */
  approvedNote?: string;
  /** "Ajukan estimasi": biaya yang diajukan. Estimasi tiket ikut diisi bila masih kosong. */
  cost?: number;
}

const stamp = (actor: QuickActor | null) => ({ by: actor?.id ?? '', byName: actor?.name ?? '' });

/**
 * Perpindahan tahap tanpa dialog (L-108, PRD F-03.8): Diagnosa, Konfirmasi biaya, Tunggu part, Pengerjaan.
 * Aturannya sama dengan `applyStatus` di StatusModal: tiket basi ditolak, stok dipotong lewat
 * `computeStockDeduction`, riwayat tahap ditulis. Selesai, Lunas, dan Batal tak lewat sini (uang, garansi).
 */
export async function moveStage(service: Service, target: ServiceStatus, opts: MoveOptions): Promise<void> {
  const fresh = await repository.get('services', service.id);
  if (
    fresh &&
    (fresh.status !== service.status ||
      (fresh.estimateDecision ?? null) !== (service.estimateDecision ?? null) ||
      fresh.downPayment !== service.downPayment ||
      JSON.stringify(fresh.spareparts) !== JSON.stringify(service.spareparts))
  ) {
    throw new StaleTicketError();
  }
  const { deductions, updated } = computeStockDeduction(service.spareparts, target);
  // Baris lama yang belum dipotong: stok dan tanda `deducted` ditulis bersama (0064).
  if (deductions.length) await saveServiceParts(service, updated);

  const now = new Date().toISOString();
  const who = stamp(opts.actor);
  const base = [
    ...(service.history ?? []),
    ...(opts.approvedNote
      ? [{ at: now, status: 'edit' as const, ...who, note: opts.approvedNote, internal: true }]
      : []),
  ];
  // Server (0107) menolak keputusan dan tahap berubah dalam satu penulisan: keputusan lebih dulu, tahap tetap
  // Konfirmasi biaya. Bila penulisan tahap gagal, tiket tinggal Disetujui di Konfirmasi biaya (keadaan sah).
  if (opts.approvedNote) {
    await repository.patch('services', service.id, {
      estimateDecision: 'disetujui',
      estimateDecidedAt: now,
      estimateDecidedBy: opts.actor?.id ?? null,
      estimateDecidedByName: opts.actor?.name ?? '',
      updatedAt: now,
      history: base,
    });
  }
  await repository.patch('services', service.id, {
    status: target,
    updatedAt: now,
    ...(deductions.length ? { spareparts: updated } : {}),
    ...(opts.cost !== undefined
      ? { finalCost: opts.cost, ...(service.estimateCost > 0 ? {} : { estimateCost: opts.cost }) }
      : {}),
    history: [...base, { at: now, status: target, ...who, note: STATUS_LABELS[target], internal: false }],
  });
  logActivity({
    action: 'service.status',
    entityType: 'service',
    entityId: service.id,
    entityLabel: service.serviceNo,
    meta: { from: service.status, to: target },
  });
}

/**
 * "Pelanggan menolak" oleh Teknisi, yang tak boleh membatalkan: keputusan Ditolak dicatat dan tiket tetap di
 * Konfirmasi biaya sampai Admin atau Pemilik membatalkannya (F-03.4).
 */
export async function recordRejection(service: Service, actor: QuickActor | null, note: string): Promise<void> {
  const fresh = (await repository.get('services', service.id)) ?? service;
  if (!canDecideEstimate(fresh)) throw new StaleTicketError();
  const now = new Date().toISOString();
  const who = stamp(actor);
  await repository.patch('services', service.id, {
    estimateDecision: 'ditolak',
    estimateDecidedAt: now,
    estimateDecidedBy: actor?.id ?? null,
    estimateDecidedByName: actor?.name ?? '',
    updatedAt: now,
    history: [...(fresh.history ?? []), { at: now, status: 'edit' as const, ...who, note, internal: true }],
  });
}
