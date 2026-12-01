/**
 * Helper murni untuk halaman lacak publik. Dipisah dari komponennya supaya
 * kalimat yang dibaca pelanggan bisa diuji tanpa merender apa pun. Kalimatnya
 * tinggal di kamus i18n; helper ini hanya memilih kuncinya.
 */
import type { TranslationKey } from '@/i18n';
import type { Service } from '@/data/types';
import { interpolate } from './notify';
import { PICKUP_NOTE, UNPICK_NOTE } from './services';

/**
 * "Lalu saya harus apa?" — pertanyaan yang selama ini tidak dijawab halaman
 * lacak. Statusnya saja tidak cukup: "Selesai" tanpa kelanjutan membuat orang
 * menunggu dikabari, padahal unitnya sudah bisa diambil.
 *
 * `tone` memisahkan tiga sikap yang berbeda secara visual: `action` menuntut
 * pelanggan bergerak, `wait` justru menenangkan (tidak ada yang perlu
 * dilakukan), `done` menutup perkara.
 */
export interface NextStep {
  tone: 'action' | 'wait' | 'done';
  textKey: TranslationKey;
}

export function nextStepFor(status: string, pickedUp: boolean): NextStep {
  // Sudah diambil menang atas status apa pun: tiket 'selesai' yang unitnya
  // sudah di tangan pelanggan tidak boleh lagi menyuruh datang ke toko.
  // Tiket batal yang unitnya sudah di tangan pelanggan dikembalikan, bukan diambil (L-77).
  if (pickedUp)
    return { tone: 'done', textKey: status === 'batal' ? 'tracking.next.returned' : 'tracking.next.pickedUp' };

  switch (status) {
    case 'selesai':
    case 'lunas':
      return { tone: 'action', textKey: 'tracking.next.ready' };
    case 'konfirmasi':
      return { tone: 'action', textKey: 'tracking.next.confirm' };
    case 'batal':
      return { tone: 'action', textKey: 'tracking.next.cancelled' };
    case 'tunggu':
      return { tone: 'wait', textKey: 'tracking.next.waitingParts' };
    default:
      return { tone: 'wait', textKey: 'tracking.next.inProgress' };
  }
}

/**
 * "Ada perkembangan gak?" dijawab kebaruannya, bukan tanggalnya. Tanggal
 * absolut tetap tampil di timeline, jadi di atas 7 hari helper ini menyerah
 * (null) daripada mengulang informasi yang sama dengan kata lain.
 *
 * `t` diterima sebagai argumen (bukan `useT`) agar helper tetap murni.
 */
export function relativeSince(
  iso: string,
  t: (key: TranslationKey) => string,
  now: number = Date.now(),
): string | null {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  const diff = now - at;
  // Jam perangkat pelanggan bisa lebih lambat dari server; anggap saja baru.
  if (diff < 60_000) return t('tracking.justNow');
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return interpolate(t('tracking.minutesAgo'), { n: String(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return interpolate(t('tracking.hoursAgo'), { n: String(hours) });
  const days = Math.floor(hours / 24);
  if (days === 1) return t('tracking.yesterday');
  if (days <= 7) return interpolate(t('tracking.daysAgo'), { n: String(days) });
  return null;
}

// ---------------------------------------------------------------------------
// Kode lacak (0100)

/**
 * 10 karakter Crockford base32, dibuat server (`gen_track_code()`, 0100); klien
 * hanya memeriksa bentuknya. Tanpa I, L, O, U: pada kertas termal yang pudar I/L
 * dan 1, serta O dan 0, paling sering tertukar, jadi huruf itu tak pernah
 * dipakai dan dibaca sebagai angkanya saat diketik.
 */
const TRACK_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/**
 * Yang diketik atau dipindai pelanggan menjadi kode baku, atau null bila bukan
 * kode. Cermin normalisasi `track_service_by_code`: huruf kecil, spasi, tanda
 * hubung, serta I, L, dan O yang terbaca dari kertas tetap menemukan tiketnya.
 */
export function normalizeTrackCode(input: string): string | null {
  const code = input
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return TRACK_CODE_RE.test(code) ? code : null;
}

// ---------------------------------------------------------------------------
// Isi publik dan masa aktif link (L-77, migrasi 0114)

/** Satu langkah riwayat yang boleh dibaca pelanggan: tahap dan waktu, tanpa nama staf atau catatan. */
export interface TrackHistoryItem {
  status: string;
  at: string;
  /** Hanya penanda ambil dan batal-ambil, supaya Diambil dan Dikembalikan bisa dibedakan. */
  note?: string;
  /** Salinan S&K pada entri "Unit diterima" (dibaca lewat `termsOf`). */
  terms?: unknown;
}

const MARKER_NOTES: readonly string[] = [PICKUP_NOTE, UNPICK_NOTE];

/** Bentuk riwayat mentah (tiket lokal atau jawaban server lama) yang diterima {@link publicTrackHistory}. */
interface RawHistoryItem {
  status: string;
  at: string;
  note?: string;
  internal?: boolean;
  terms?: unknown;
}

/**
 * Riwayat untuk halaman lacak. Server (0114) sudah menyaring hal yang sama sebelum
 * mengirim; fungsi ini menjadi dua hal: jalur lokal tanpa server (dev, pratinjau) dan
 * sabuk kedua bila server lama masih mengirim riwayat mentah. Alasan batal, biaya cek,
 * jumlah DP, catatan penanganan, dan nama staf tidak pernah lolos (F-04.3, F-04.8, P27.1).
 */
export function publicTrackHistory(history: readonly RawHistoryItem[]): TrackHistoryItem[] {
  return history
    .filter((h) => !h.internal && !!h.status && (h.status !== 'edit' || MARKER_NOTES.includes(h.note ?? '')))
    .map((h) => ({
      status: h.status,
      at: h.at,
      ...(h.note && MARKER_NOTES.includes(h.note) ? { note: h.note } : {}),
      ...(h.terms != null ? { terms: h.terms } : {}),
    }));
}

/** Hari tenggang link sesudah garansi terpanjang, hari Diambil, atau hari Dibatalkan (G-24, P18.11, P27.3). */
export const TRACK_LINK_GRACE_DAYS = 30;

const WIB_MS = 7 * 3_600_000;
const wibDay = (d: Date | string): string => new Date(new Date(d).getTime() + WIB_MS).toISOString().slice(0, 10);
const plusDays = (ymd: string, n: number): string =>
  new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Apakah link lacak tiket ini masih aktif. Cermin `track_public_row` (0114), dipakai jalur
 * lokal; aturannya ditulis di AFD F-04 dan diuji berpasangan dengan simulasi PG16.
 * Tanggal menurut WIB, hari terakhir masih aktif:
 *  - Dibatalkan (juga yang sudah Dikembalikan): 30 hari sesudah Dibatalkan.
 *  - Belum Diambil: aktif.
 *  - Diambil: 30 hari sesudah yang lebih akhir antara garansi terpanjang dan hari Diambil,
 *    jadi garansi 0 atau garansi yang habis sebelum Diambil = 30 hari sesudah Diambil.
 */
export function trackLinkActive(
  s: Pick<
    Service,
    'status' | 'pickedUp' | 'pickedUpAt' | 'updatedAt' | 'history' | 'warrantyServiceUntil' | 'warrantyPartsUntil' | 'spareparts'
  >,
  now: Date = new Date(),
): boolean {
  const today = wibDay(now);
  if (s.status === 'batal') {
    const batalAt = (s.history ?? [])
      .filter((h) => h.status === 'batal')
      .map((h) => h.at)
      .reduce<string | null>((latest, at) => (latest === null || Date.parse(at) > Date.parse(latest) ? at : latest), null);
    return today <= plusDays(wibDay(batalAt ?? s.updatedAt), TRACK_LINK_GRACE_DAYS);
  }
  if (!s.pickedUp) return true;
  const base = [
    wibDay(s.pickedUpAt ?? s.updatedAt),
    ...[s.warrantyServiceUntil, s.warrantyPartsUntil, ...(s.spareparts ?? []).map((p) => p.warrantyUntil)]
      .filter((d): d is string => !!d)
      .map((d) => d.slice(0, 10)),
  ].reduce((max, d) => (d > max ? d : max));
  return today <= plusDays(base, TRACK_LINK_GRACE_DAYS);
}

/** Titik workshop: outlet tiket bila punya titik, selain itu outlet utama, selain itu outlet mana pun yang punya. */
export function workshopPoint(
  outlets: readonly { id: string; isPrimary: boolean; lat?: number | null; lng?: number | null }[],
  outletId: string | null | undefined,
): { lat: number; lng: number } | null {
  const withPoint = outlets.filter(
    (o) => typeof o.lat === 'number' && typeof o.lng === 'number' && Number.isFinite(o.lat) && Number.isFinite(o.lng),
  );
  const pick = withPoint.find((o) => o.id === outletId) ?? withPoint.find((o) => o.isPrimary) ?? withPoint[0];
  return pick ? { lat: pick.lat as number, lng: pick.lng as number } : null;
}

/**
 * Alamat tombol "Rute" (Google Maps, mode arah). Titik terisi = koordinat persis; titik kosong =
 * Maps mencari alamat toko; keduanya kosong = null dan tombol tidak tampil (P27.2).
 */
export function routeUrl(
  point: { lat: number | null; lng: number | null } | null,
  address: string,
): string | null {
  const base = 'https://www.google.com/maps/dir/?api=1&destination=';
  if (
    point &&
    point.lat != null &&
    point.lng != null &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  ) {
    return base + point.lat + ',' + point.lng;
  }
  const a = address.trim();
  return a ? base + encodeURIComponent(a) : null;
}
