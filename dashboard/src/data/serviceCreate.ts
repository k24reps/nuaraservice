import type { Service } from './types';

/**
 * Menyimpan tiket BARU dengan aman diulang (PRD F-01.11, L-75, P18.40). Satu form membawa satu
 * `clientKey` yang sama di setiap percobaan; server menolak penanda kembar di toko yang sama
 * (migrasi 0112, indeks `uq_services_client_key`). Bila penolakan itu datang, percobaan sebelumnya
 * ternyata sudah tersimpan (balasannya yang hilang): ambil tiket yang ada, jangan buat yang baru.
 */
export interface ServiceWriter {
  put(collection: 'services', record: Service): Promise<Service>;
  /** Hanya ada di adapter cloud; adapter lokal tak punya jaringan yang bisa putus. */
  getServiceByClientKey?(key: string): Promise<Service | null>;
}

export interface SavedService {
  service: Service;
  /** true = tiket ini sudah dibuat percobaan sebelumnya; tidak ada tiket baru. */
  replayed: boolean;
}

/** Galat tolak-penanda-kembar dari server (unique violation pada indeks penanda form). */
export function isDuplicateClientKey(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  return !!err && err.code === '23505' && String(err.message ?? '').includes('uq_services_client_key');
}

/**
 * Koneksi putus atau server tak terjangkau (bukan penolakan dari server). Pada kasus ini isian tetap
 * dan tombol Simpan berubah menjadi Coba lagi.
 */
export function isConnectionError(e: unknown, online: boolean = typeof navigator === 'undefined' || navigator.onLine): boolean {
  if (!online) return true;
  const msg = String((e as { message?: string } | null)?.message ?? e ?? '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('network error') ||
    msg.includes('fetch failed')
  );
}

export async function saveNewService(writer: ServiceWriter, record: Service): Promise<SavedService> {
  try {
    return { service: await writer.put('services', record), replayed: false };
  } catch (e) {
    const key = record.clientKey;
    if (key && isDuplicateClientKey(e) && writer.getServiceByClientKey) {
      const existing = await writer.getServiceByClientKey(key);
      if (existing) return { service: existing, replayed: true };
    }
    throw e;
  }
}
