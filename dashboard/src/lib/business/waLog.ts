import type { Service, ServiceHistoryEntry } from '@/data/types';
import { WA_TEMPLATE_LABELS, type WaTemplateKey } from './notify';

/**
 * Catatan pengiriman WhatsApp (PRD F-05.4, L-76, P18.9): tiap kali staf mengirim lewat aplikasi, riwayat
 * internal tiket mencatat jenis pesan, siapa, dan kapan ("Pesan Selesai dikirim" oleh Admin Sari). Entri
 * internal tidak tampil di halaman lacak pelanggan.
 */
export function waSentEntry(args: {
  kind: WaTemplateKey;
  me: { id: string; name: string } | null | undefined;
  now: string;
}): ServiceHistoryEntry {
  return {
    at: args.now,
    status: 'edit',
    by: args.me?.id ?? '',
    byName: args.me?.name ?? '',
    note: `Pesan ${WA_TEMPLATE_LABELS[args.kind]} dikirim`,
    internal: true,
    waKind: args.kind,
  };
}

/**
 * Penanda "Link belum dikirim": pesan Diterima belum tercatat terkirim. Hanya tiket yang masih berjalan:
 * yang sudah diambil atau dibatalkan tak lagi perlu link lacak. Tiket dari sebelum 0113 sudah diisi
 * migrasi, jadi tak ikut. Kartu ini murni dari keadaan tiket dan hilang sendiri saat pesan terkirim.
 */
export function isLinkUnsent(service: Pick<Service, 'linkSentAt' | 'status' | 'pickedUp'>): boolean {
  return !service.linkSentAt && service.status !== 'batal' && !service.pickedUp;
}

export function linkUnsentCount(open: readonly Parameters<typeof isLinkUnsent>[0][]): number {
  return open.filter(isLinkUnsent).length;
}

/**
 * Template yang ditawarkan di dialog WhatsApp. "Minta ulasan" hanya bila link ulasan Google sudah
 * diisi (PRD F-05.3); tanpa link tab itu tak tampil.
 */
export function visibleWaTemplateKeys<K extends string>(keys: readonly K[], hasReviewLink: boolean): K[] {
  return keys.filter((k) => k !== 'ulasan' || hasReviewLink);
}
