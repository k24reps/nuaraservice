/**
 * Pesan galat dari server yang tampil di layar staf, dinetralkan di klien (L-83, lanjutan L-82).
 *
 * Fungsi database warisan FixMaster masih menulis "Outlet di luar penugasan Anda" (52 fungsi) dan pesan
 * SaaS ("Langganan tidak aktif", "Paket ini ...") yang tak berlaku untuk satu workshop. Menulis ulang
 * puluhan fungsi hanya demi teks terlalu berisiko, jadi teksnya diganti di satu titik: setiap galat RPC
 * dan tulisan tabel lewat sini sebelum menjadi toast. Teks pengganti ditulis di AFD (Pesan galat server).
 */
const REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Outlet di luar penugasan Anda\.?/g, 'Cabang ini di luar penugasan akun ini.'],
  [/^Langganan tidak aktif\.?$/, 'Toko sedang tidak aktif. Hubungi Pemilik.'],
  [/^Paket ini dibatasi (\d+) outlet\..*$/, 'Batas jumlah cabang tercapai ($1).'],
  [/^Paket ini dibatasi (\d+) wallet\..*$/, 'Batas jumlah akun kas tercapai ($1).'],
  [/^Paket ini hanya untuk (\d+) pengguna\..*$/, 'Batas jumlah pengguna tercapai ($1).'],
];

export function neutralServerMessage(message: string): string {
  let out = message;
  for (const [pattern, replacement] of REPLACEMENTS) out = out.replace(pattern, replacement);
  return out;
}

/**
 * Pesan untuk penolakan RLS (SQLSTATE 42501) tanpa pesan khusus dari fungsi. Istilah peran sengaja tidak
 * diubah (CLAUDE.md butir 4: istilah layar mengikuti PRD hanya lewat langkah IPD); yang dibuang hanya
 * "akun toko sedang ditangguhkan", warisan SaaS FixMaster.
 */
export const FORBIDDEN_MESSAGE = 'Ditolak: tindakan ini memerlukan peran owner/admin.';
