/**
 * Nomor WA yang diterima form tiket (PRD F-01.3, L-75, P18.14): nomor seluler Indonesia dalam
 * bentuk 08xx (10-13 digit), 628xx (11-14 digit), atau +628xx. Spasi, titik, tanda hubung, dan
 * kurung diabaikan. Disimpan seragam sebagai 628 diikuti 8-11 digit; format lain null.
 *
 * Pencocokan pelanggan tetap lewat `normalizePhone` (customers.ts), yang menyamakan 0 dan 62,
 * jadi nomor lama yang tersimpan 08xx tetap dikenali sebagai orang yang sama.
 */
export function canonicalIdPhone(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  // Hanya digit, pemisah yang diabaikan, dan satu "+" di awal. Huruf atau simbol lain: bukan nomor.
  if (!/^\+?[\d\s.\-()]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  // "+" berarti kode negara: hanya +62 yang diterima.
  if (raw.startsWith('+') && !digits.startsWith('62')) return null;
  if (digits.startsWith('08')) {
    return digits.length >= 10 && digits.length <= 13 ? `62${digits.slice(1)}` : null;
  }
  if (digits.startsWith('628')) {
    return digits.length >= 11 && digits.length <= 14 ? digits : null;
  }
  return null;
}

/**
 * Nomor untuk dibaca orang di kertas (nota, L-78, P28.1): 0812 3456 7890. Nomor yang bisa
 * diseragamkan dicetak berbentuk lokal, empat digit per kelompok; yang tidak (data lama yang
 * aneh) dicetak apa adanya, dipangkas, supaya nota tak pernah mengubah nomor jadi sesuatu yang lain.
 */
export function displayIdPhone(input: string): string {
  const canon = canonicalIdPhone(input);
  if (!canon) return input.trim();
  return ('0' + canon.slice(2)).replace(/(\d{4})(?=\d)/g, '$1 ');
}

/**
 * Bentuk nomor untuk PENCARIAN (L-83): hanya digit, awalan 62 disamakan dengan 0. Nomor tiket disimpan
 * 628xx sejak L-75, sedangkan Admin mengetik nomor seperti yang diucapkan pelanggan ("0812 3456 7890");
 * tanpa penyeragaman ini keduanya tak pernah cocok. Cermin `service_ids_by_phone` (migrasi 0118).
 */
export function searchablePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  return digits.startsWith('62') ? `0${digits.slice(2)}` : digits;
}
