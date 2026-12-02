import { beforeEach, describe, expect, it, vi } from 'vitest';

const wallets: Record<string, { name: string; balance: number }> = {};
vi.mock('@/data', () => ({
  repository: { get: vi.fn(async (_c: string, id: string) => wallets[id] ?? null) },
}));

import { assertWalletCovers } from './walletGuard';

describe('assertWalletCovers (L-81)', () => {
  beforeEach(() => {
    wallets['w1'] = { name: 'Kas Laci', balance: 300_000 };
  });

  it('menolak uang keluar yang melebihi saldo dengan pesan "tidak cukup (tersisa ...)"', async () => {
    await expect(assertWalletCovers('w1', 500_000)).rejects.toThrow('Saldo Kas Laci tidak cukup (tersisa Rp 300.000)');
  });

  it('meloloskan yang tertutup saldo, nominal nol, tanpa akun, dan akun yang tak ditemukan', async () => {
    await expect(assertWalletCovers('w1', 300_000)).resolves.toBeUndefined();
    await expect(assertWalletCovers('w1', 0)).resolves.toBeUndefined();
    await expect(assertWalletCovers(null, 500_000)).resolves.toBeUndefined();
    await expect(assertWalletCovers('', 500_000)).resolves.toBeUndefined();
    await expect(assertWalletCovers('tak-ada', 500_000)).resolves.toBeUndefined();
  });
});
