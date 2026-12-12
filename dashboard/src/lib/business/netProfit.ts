import { CAPITAL_EXPENSE_CATEGORY } from './finance';

/**
 * Pasangan "Laba bersih | Prive" di bawah baris Laba usaha pada Laporan.
 *
 * Laba bersih SAMA dengan laba usaha; angkanya tidak dihitung ulang di sini.
 * Prive tidak mengurangi laba (bukan beban usaha, lihat `isCapitalFlow`), jadi
 * pasangan ini hanya menaruh dua angka itu berdampingan agar Pemilik tidak
 * mengurangkan prive sendiri dari laba. Satu fungsi dipakai layar dan kertas
 * cetak supaya aturan "kapan tampil" tidak bisa berbeda di keduanya.
 */
export interface NetProfitPair {
  /** Sama dengan laba usaha; negatif bila rugi. */
  net: number;
  /** Jumlah Prive dalam periode, selalu >= 0. */
  ownerDraw: number;
  /** Rugi: label berganti "Rugi bersih". */
  loss: boolean;
}

export function netProfitPair(o: {
  /** Laba usaha periode (`breakEven.surplus`). */
  operating: number;
  /** Ada beban operasional tercatat; tanpa itu baris Laba usaha pun tidak tampil. */
  hasOverhead: boolean;
  /** Periode masih berjalan: angkanya jarak ke impas, belum laba. */
  running: boolean;
  expenses: { category: string; amount: number }[];
}): NetProfitPair | null {
  // Periode berjalan membandingkan laba sampai hari ini dengan beban SEBULAN
  // penuh; menyebutnya "laba bersih" menyesatkan, jadi pasangan tidak tampil.
  if (o.running || !o.hasOverhead) return null;
  let ownerDraw = 0;
  for (const e of o.expenses) if (e.category === CAPITAL_EXPENSE_CATEGORY) ownerDraw += e.amount;
  return { net: o.operating, ownerDraw, loss: o.operating < 0 };
}
