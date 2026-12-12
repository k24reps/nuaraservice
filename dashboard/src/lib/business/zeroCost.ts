/**
 * Alasan wajib untuk biaya final Rp 0 (L-101, P48, PRD F-07.10). Server (0123) menegakkan hal
 * yang sama lewat entri riwayat terakhir; aturan di sini hanya menentukan kapan form meminta
 * alasan, supaya penolakan server jarang terlihat pengguna.
 */

/** Sama dengan batas kolom alasan serah kurang bayar (HandoverModal). */
export const ZERO_REASON_MAX = 200;

export function cleanZeroReason(raw: string | undefined | null): string {
  return (raw ?? '').trim().slice(0, ZERO_REASON_MAX);
}

/**
 * Tiket menjadi Lunas dengan biaya final Rp 0. Selesai Rp 0 yang belum dilunasi tetap dialog
 * konfirmasi biasa: uang "tidak masuk" baru dibukukan saat Lunas. Tiket klaim garansi
 * dikecualikan karena Rp 0 memang wajar di sana.
 */
export function settlesAtZero(o: { cost: number; paying: boolean; warrantyClaimOf?: string | null }): boolean {
  return o.paying && o.cost === 0 && !o.warrantyClaimOf;
}

/** Koreksi Biaya yang menurunkan tiket Lunas dari angka positif ke Rp 0. */
export function correctsToZero(o: { oldFinal: number; newFinal: number; warrantyClaimOf?: string | null }): boolean {
  return o.newFinal === 0 && o.oldFinal > 0 && !o.warrantyClaimOf;
}
