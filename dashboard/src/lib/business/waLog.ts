import type { Service, ServiceHistoryEntry, ServiceStatus } from '@/data/types';
import { WA_TEMPLATE_LABELS, type WaTemplateKey } from './notify';
import { isHandedUnpaid } from './services';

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
 * diisi (PRD F-05.3). Unit yang diserahkan dengan sisa tagihan (`handedUnpaid`, L-93, P39.4) tidak ditawari
 * "Diambil" (menyatakan lunas), "Selesai" dan "Ingatkan Ambil" (berbunyi siap diambil, padahal unit sudah
 * dibawa); hanya ia yang ditawari "Diambil, kurang bayar".
 */
export function visibleWaTemplateKeys<K extends string>(
  keys: readonly K[],
  hasReviewLink: boolean,
  handedUnpaid = false,
): K[] {
  return keys.filter((k) => {
    if (k === 'ulasan') return hasReviewLink;
    if (k === 'diambil' || k === 'selesai' || k === 'pengingat_ambil') return !handedUnpaid;
    if (k === 'diambil_kurang') return handedUnpaid;
    return true;
  });
}

/** Template yang terpilih saat dialog WhatsApp dibuka tanpa tawaran: serah kurang bayar mengikuti keadaan tiketnya. */
export function defaultWaTemplate(service: Parameters<typeof isHandedUnpaid>[0]): WaTemplateKey {
  return isHandedUnpaid(service) ? 'diambil_kurang' : 'selesai';
}

/**
 * Tawaran WhatsApp sesudah status tersimpan (L-85, P32): kunci template tahap yang baru dicapai, atau null
 * bila tahap itu tak ditawari. Hanya tahap yang butuh tindakan pelanggan atau menutup urusan: Diagnosa,
 * Tunggu part (halaman lacak sudah menampilkannya, L-108), Pengerjaan, dan Lunas tanpa serah tak ditawari. Tiket Express melompati Konfirmasi biaya, jadi pesan
 * konfirmasi tak relevan. `handedOver` = unit dilunasi sekaligus diserahkan (Express, "Serahkan unit"):
 * yang dikabarkan serahnya, bukan tahap Selesai.
 */
export function waOfferAfterStatus(args: {
  target: ServiceStatus;
  isExpress: boolean;
  handedOver: boolean;
}): WaTemplateKey | null {
  if (args.handedOver) return 'diambil';
  switch (args.target) {
    case 'konfirmasi':
      return args.isExpress ? null : 'konfirmasi';
    case 'selesai':
      return 'selesai';
    case 'batal':
      return 'batal';
    default:
      return null;
  }
}

/**
 * Tawaran sesudah tombol "Tandai diambil" (L-85): pesan Diambil bila unit benar-benar diserahkan.
 * Membatalkan tanda ambil tak ditawari apa pun, dan tiket Dibatalkan yang unitnya dikembalikan tak punya
 * pesan Diambil ("sudah diambil dan lunas" salah untuknya).
 */
export function waOfferAfterPickup(args: { nowPicked: boolean; returning: boolean }): WaTemplateKey | null {
  return args.nowPicked && !args.returning ? 'diambil' : null;
}

/**
 * Tawaran sesudah serah dengan sisa tagihan (HandoverModal, L-93): pesan khusus kurang bayar, karena
 * "Diambil" menyatakan unit sudah lunas.
 */
export const WA_OFFER_AFTER_HANDOVER: WaTemplateKey = 'diambil_kurang';
