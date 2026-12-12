import { describe, expect, it } from 'vitest';
import { ZERO_REASON_MAX, cleanZeroReason, correctsToZero, settlesAtZero } from './zeroCost';

/** L-101 (P48): alasan wajib untuk Lunas dengan biaya final Rp 0. Contoh: FM-0214 Bu Rina, ganti kabel, Rp 0. */
describe('settlesAtZero', () => {
  it('menjadi Lunas dengan biaya Rp 0: butuh alasan', () => {
    expect(settlesAtZero({ cost: 0, paying: true })).toBe(true);
    expect(settlesAtZero({ cost: 0, paying: true, warrantyClaimOf: null })).toBe(true);
  });

  it('Selesai Rp 0 yang belum dilunasi tetap dialog konfirmasi biasa', () => {
    expect(settlesAtZero({ cost: 0, paying: false })).toBe(false);
  });

  it('biaya di atas Rp 0 tidak butuh alasan', () => {
    expect(settlesAtZero({ cost: 450_000, paying: true })).toBe(false);
  });

  it('tiket klaim garansi dikecualikan', () => {
    expect(settlesAtZero({ cost: 0, paying: true, warrantyClaimOf: 'tiket-asli' })).toBe(false);
  });
});

describe('correctsToZero', () => {
  it('Lunas Rp 250.000 dikoreksi ke Rp 0: butuh alasan', () => {
    expect(correctsToZero({ oldFinal: 250_000, newFinal: 0 })).toBe(true);
  });

  it('koreksi ke angka lain, atau dari Rp 0 naik, tidak butuh alasan', () => {
    expect(correctsToZero({ oldFinal: 250_000, newFinal: 100_000 })).toBe(false);
    expect(correctsToZero({ oldFinal: 0, newFinal: 300_000 })).toBe(false);
    expect(correctsToZero({ oldFinal: 0, newFinal: 0 })).toBe(false);
  });

  it('tiket klaim garansi dikecualikan', () => {
    expect(correctsToZero({ oldFinal: 250_000, newFinal: 0, warrantyClaimOf: 'tiket-asli' })).toBe(false);
  });
});

describe('cleanZeroReason', () => {
  it('membuang spasi tepi dan nilai kosong', () => {
    expect(cleanZeroReason('  perbaikan ulang tanpa biaya  ')).toBe('perbaikan ulang tanpa biaya');
    expect(cleanZeroReason('   ')).toBe('');
    expect(cleanZeroReason(undefined)).toBe('');
    expect(cleanZeroReason(null)).toBe('');
  });

  it('memotong di batas yang sama dengan alasan serah kurang bayar', () => {
    expect(ZERO_REASON_MAX).toBe(200);
    expect(cleanZeroReason('a'.repeat(300))).toHaveLength(200);
  });
});
