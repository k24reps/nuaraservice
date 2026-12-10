import { neutralServerMessage } from '@/lib/business/serverMessage';
import { normalizeTrackCode } from '@/lib/business/trackCode';

/**
 * Klien lacak publik (RPC `track_service_by_code`). Sengaja TIDAK memakai supabase-js: halaman
 * lacak hanya butuh satu panggilan anon, dan supabase-js menambah ±50 kB gzip yang harus diunduh
 * pelanggan di jaringan seluler sebelum halaman bisa menampilkan apa pun (F-04.6, L-89).
 * Berkas ini hanya boleh mengimpor modul tanpa dependensi berat; titik masuk halaman lacak
 * memuatnya sebelum bagian aplikasi lainnya.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Sama artinya dengan `isSupabaseConfigured` di supabase-client, tanpa menarik supabase-js. */
export const isTrackConfigured = Boolean(url && anonKey);

/**
 * Public tracking lookup result (safe fields only — no internal history).
 *
 * Sejak 0114 server menjawab satu baris `active = false` untuk link yang lewat masa aktif,
 * tiket terhapus, kode tak terdaftar, dan kode salah bentuk: hanya `orgName` dan `orgPhone`
 * yang berisi (tombol "Chat WhatsApp"), semua isian tiket kosong. Server lama tidak
 * mengirim `active`; itu dibaca aktif.
 */
export interface TrackServiceResult {
  /** false = link tidak aktif atau tidak ditemukan; isian tiket di bawah kosong. */
  active: boolean;
  serviceNo: string;
  device: string;
  category: string;
  status: string;
  orgName: string;
  /** Store contact, so customers know who/where to reach. No pricing exposed. */
  orgPhone: string;
  orgAddress: string;
  orgLogoUrl: string | null;
  /** Owner-written note shown on the public tracking page (settings.publicNote). */
  orgNote: string;
  /** Teks pemberitahuan privasi dari Pengaturan (L-70); kosong = tidak tampil. */
  orgPrivacyNotice: string;
  /** Titik workshop untuk tombol Rute; null bila belum diisi di Pengaturan > Outlet. */
  orgLat: number | null;
  orgLng: number | null;
  /** Kelengkapan yang dititipkan (teks bebas dari form tiket). */
  accessories: string;
  /** Warranty validity for a finished job (date strings, or null if unset). */
  warrantyServiceUntil: string | null;
  warrantyPartsUntil: string | null;
  /** Garansi per sparepart (0060): nama + tanggal akhir, null = tanpa garansi. Tanpa harga. */
  partWarranties: { name: string; until: string | null }[];
  pickedUp: boolean;
  /** History entries already filtered server-side to non-internal only. */
  /** `terms`: salinan S&K di entri "Unit diterima" (jsonb mentah, dibaca lewat `termsOf`). */
  publicHistory: { status: string; at: string; note?: string; internal?: boolean; terms?: unknown }[];
}

/** Batas lacak per IP terlampaui (0100). Bukan "tidak ditemukan": cukup menunggu. */
export class TrackRateLimitedError extends Error {
  constructor() {
    super('rate_limited');
    this.name = 'TrackRateLimitedError';
  }
}

/** Baris mentah track_service / track_service_by_code (bentuknya sama). */
interface TrackRow {
  service_no: string | null;
  device: string | null;
  category: string | null;
  status: string | null;
  org_name: string;
  org_phone: string | null;
  org_address: string | null;
  org_logo_url: string | null;
  org_public_note: string | null;
  warranty_service_until: string | null;
  warranty_parts_until: string | null;
  part_warranties: TrackServiceResult['partWarranties'] | null;
  picked_up: boolean | null;
  public_history: TrackServiceResult['publicHistory'] | null;
  /** Kolom 0114; undefined dari server yang belum menerapkannya. */
  active?: boolean | null;
  accessories?: string | null;
  org_privacy_notice?: string | null;
  org_lat?: number | null;
  org_lng?: number | null;
}

function toTrackResult(row: TrackRow): TrackServiceResult {
  return {
    active: row.active ?? true,
    serviceNo: row.service_no ?? '',
    device: row.device ?? '',
    category: row.category ?? '',
    status: row.status ?? '',
    orgName: row.org_name,
    orgPhone: row.org_phone ?? '',
    orgAddress: row.org_address ?? '',
    orgLogoUrl: row.org_logo_url ?? null,
    orgNote: row.org_public_note ?? '',
    orgPrivacyNotice: row.org_privacy_notice ?? '',
    orgLat: row.org_lat ?? null,
    orgLng: row.org_lng ?? null,
    accessories: row.accessories ?? '',
    warrantyServiceUntil: row.warranty_service_until ?? null,
    warrantyPartsUntil: row.warranty_parts_until ?? null,
    // Kosong sampai migrasi 0060 diterapkan; halaman lacak lalu memakai tanggal tunggal.
    partWarranties: row.part_warranties ?? [],
    pickedUp: row.picked_up ?? false,
    publicHistory: row.public_history ?? [],
  };
}

interface RpcError {
  code?: string;
  message?: string;
}

async function requestTrack(code: string): Promise<TrackServiceResult | null> {
  if (!url || !anonKey) throw new Error('Supabase tidak terkonfigurasi');
  const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/track_service_by_code`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_code: code }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as RpcError | null;
    if (res.status === 429 || err?.code === 'PT429' || err?.message === 'rate_limited') {
      throw new TrackRateLimitedError();
    }
    throw new Error(neutralServerMessage(err?.message ?? `HTTP ${res.status}`));
  }
  const data = (await res.json()) as TrackRow | TrackRow[] | null;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? toTrackResult(row) : null;
}

/**
 * Jawaban yang sudah diminta titik masuk sebelum halamannya selesai dimuat. Dipakai SEKALI oleh
 * pemanggil pertama dengan kode yang sama; pemanggil berikutnya (coba lagi, kode lain) bertanya
 * ke server lagi.
 */
let prefetched: { code: string; promise: Promise<TrackServiceResult | null> } | null = null;

/**
 * Kode yang akan ditanyakan halaman lacak untuk sebuah alamat, atau null bila alamat itu bukan
 * milik halaman lacak. Cermin rute: `/t/<kode>` di host mana pun, `/<kode>` di host lacak, dan
 * alamat lain di host lacak ditanyakan sebagai kode kosong (server menjawabnya sebagai link
 * tidak aktif, F-04.7). Kode salah bentuk dikirim apa adanya, seperti halamannya.
 */
export function trackLookupCode(pathname: string, onTrackHost: boolean): string | null {
  const parts = pathname.split('/').filter(Boolean);
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  let raw = '';
  if (parts.length === 2 && parts[0] === 't') raw = decode(parts[1]);
  else if (!onTrackHost) return null;
  else if (parts.length === 1) raw = decode(parts[0]);
  return normalizeTrackCode(raw) ?? raw;
}

/** Mulai bertanya ke server SEKARANG, selagi kode halaman lacak masih diunduh. */
export function prefetchTrack(pathname: string, onTrackHost: boolean): void {
  if (!isTrackConfigured) return;
  const code = trackLookupCode(pathname, onTrackHost);
  if (code === null) return;
  const promise = requestTrack(code);
  // Galatnya dibaca lewat promise yang dipakai halaman; salinan ini hanya mencegah peringatan
  // "unhandled rejection" bila halaman tak pernah memintanya.
  promise.catch(() => undefined);
  prefetched = { code, promise };
}

/**
 * Lacak lewat kode acak per tiket (`/t/<kode>`, RPC `track_service_by_code`,
 * 0100). Satu-satunya jalur lacak publik sejak L-83 (alamat nomor urut ditutup). Server membalas
 * HTTP 429 (SQLSTATE PT429) bila IP ini melewati 30 permintaan per menit; itu
 * dilempar sebagai {@link TrackRateLimitedError} supaya halaman bisa
 * membedakannya dari kode yang tak terdaftar (nol baris → null).
 */
export function trackServiceByCode(code: string): Promise<TrackServiceResult | null> {
  if (prefetched && prefetched.code === code) {
    const { promise } = prefetched;
    prefetched = null;
    return promise;
  }
  return requestTrack(code);
}
