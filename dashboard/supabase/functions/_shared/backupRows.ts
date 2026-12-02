/**
 * Baris cadangan yang dirakit di Edge Function `auto-backup`, dipisah dari `index.ts` supaya bisa
 * diuji Vitest (index.ts berjalan di Deno dan tidak ikut suite). Hanya logika murni di sini.
 */

/** Batas baris per permintaan PostgREST (bawaan Supabase `max_rows` = 1000). */
export const BACKUP_PAGE = 1000;

/**
 * Nomor WA tiket tinggal di `service_contacts` sejak 0106; kolom `services.customer_phone` selalu
 * kosong. Tanpa penggabungan ini cadangan otomatis tidak memuat satu pun nomor tiket, dan pemulihan
 * (yang menghapus tiket lalu menyisipkannya ulang) menghilangkan semua nomor itu. Restore
 * menyisipkan `customer_phone`, lalu trigger `services_move_phone` memindahkannya kembali.
 */
export function withServicePhones(
  services: Record<string, unknown>[],
  contacts: { service_id: unknown; phone: unknown }[],
): Record<string, unknown>[] {
  const phones = new Map<string, string>();
  for (const c of contacts) {
    if (typeof c.service_id === 'string' && typeof c.phone === 'string' && c.phone !== '') {
      phones.set(c.service_id, c.phone);
    }
  }
  return services.map((s) => ({
    ...s,
    customer_phone: phones.get(String(s.id)) ?? (typeof s.customer_phone === 'string' ? s.customer_phone : ''),
  }));
}

/** Rentang `range(from, to)` halaman ke-`page` (mulai 0). */
export function pageRange(page: number, size: number = BACKUP_PAGE): [number, number] {
  return [page * size, page * size + size - 1];
}

/** Halaman terakhir bila jumlah barisnya kurang dari ukuran halaman. */
export function isLastPage(rows: number, size: number = BACKUP_PAGE): boolean {
  return rows < size;
}
