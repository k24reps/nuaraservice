import { repository } from '@/data';
import { walletShortError } from '@/lib/business/finance';

/**
 * Pemeriksaan sebelum uang keluar (L-81, F-11.2): akun kas harus menutup jumlahnya, kalau tidak
 * dilempar "Saldo <akun> tidak cukup (tersisa Rp<x>)". Saldo dibaca segar dari repository, bukan dari
 * daftar di layar yang bisa basi. Ini hanya pesan lebih awal; yang menjamin adalah server
 * (`assert_wallet_covers`, 0117) dan, di mode lokal, pemeriksaan ini sendiri.
 *
 * Akun yang tak ditemukan dilewati: pemanggil punya pesannya sendiri, dan server menolaknya.
 */
export async function assertWalletCovers(walletId: string | null | undefined, need: number): Promise<void> {
  if (!walletId || !(need > 0)) return;
  const wallet = await repository.get('wallets', walletId);
  const error = walletShortError(wallet, need);
  if (error) throw new Error(error);
}
