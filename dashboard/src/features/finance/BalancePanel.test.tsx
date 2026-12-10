import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BalancePanel, type OutsideFlow } from './BalancePanel';
import { summarize, walletMovement } from '@/lib/business/finance';
import type { Income, Expense, Wallet, WalletTransfer } from '@/data/types';

/** Desember 2026 di toko Pemilik (L-92): angka yang dilihat Pemilik di layar produksi. */
const base = { orgId: 'o', outletId: null, createdAt: '', updatedAt: '', deletedAt: null };
const wallet = (id: string, name: string, balance: number): Wallet => ({ ...base, id, name, balance, sortOrder: 0 });
const WALLETS = [
  wallet('elek', 'Elektronik', 159_000),
  wallet('sea', 'Seabank', 3_357_238),
  wallet('qris', 'QRIS Dana', 2_609_605),
  wallet('tunai', 'Tunai', 4_262_000),
];
const inc = (walletId: string, amount: number, category = 'Servis'): Income =>
  ({ ...base, id: `i${walletId}${amount}`, walletId, amount, category, description: '', date: '2026-12-01' }) as unknown as Income;
const exp = (walletId: string, amount: number, category = 'Operasional'): Expense =>
  ({ ...base, id: `e${walletId}${amount}`, walletId, amount, category, description: '', date: '2026-12-01' }) as unknown as Expense;
const trf = (from: string, to: string, amount: number): WalletTransfer =>
  ({ ...base, id: `t${from}${to}`, fromWalletId: from, toWalletId: to, amount, status: 'done', date: '2026-12-01' }) as unknown as WalletTransfer;

const INCOMES = [
  inc('sea', 2_159, 'Selisih Kas Lebih'),
  inc('qris', 10_448_000),
  inc('qris', 200, 'Selisih Kas Lebih'),
  inc('tunai', 6_350_000),
];
const EXPENSES = [
  exp('elek', 224_000),
  exp('sea', 14_321_500),
  exp('sea', 260_700, 'Kasbon Karyawan'),
  exp('qris', 14_910),
  exp('tunai', 4_496_500),
  exp('tunai', 33_000, 'Peralatan & Inventaris'),
];
const TRANSFERS = [trf('qris', 'sea', 13_625_709), trf('tunai', 'sea', 325_000)];
const OUTSIDE: OutsideFlow[] = [
  { category: 'Selisih Kas Lebih', kind: 'income', amount: 2_359 },
  { category: 'Kasbon Karyawan', kind: 'expense', amount: 260_700 },
  { category: 'Peralatan & Inventaris', kind: 'expense', amount: 33_000 },
];

function renderPanel(over: Partial<React.ComponentProps<typeof BalancePanel>> = {}) {
  const moves = new Map(WALLETS.map((w) => [w.id, walletMovement(w.id, INCOMES, EXPENSES, TRANSFERS)]));
  const props: React.ComponentProps<typeof BalancePanel> = {
    wallets: WALLETS,
    totalBalance: WALLETS.reduce((n, w) => n + w.balance, 0),
    pastMonth: false,
    moves,
    showOpening: true,
    orgWide: false,
    filteredWalletId: null,
    onPickWallet: vi.fn(),
    summary: { income: 16_798_000, expense: 19_056_910, net: -2_258_910 },
    scopeSuffix: '',
    outside: OUTSIDE,
    walletsNote: null,
    ...over,
  };
  render(
    <MemoryRouter>
      <BalancePanel {...props} />
    </MemoryRouter>,
  );
  return props;
}

const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const row = (name: string) => screen.getByRole('button', { name: new RegExp(name) });

describe('BalancePanel (L-92)', () => {
  it('menampilkan total saldo, tiga angka bulan, dan empat wallet dalam satu panel', () => {
    renderPanel();
    expect(screen.getByText('Rp 10.387.843')).toBeTruthy();
    expect(screen.getByText('4 wallet')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Ringkasan bulan yang dilihat' });
    const items = within(list).getAllByRole('listitem').map((li) => norm(li.textContent));
    expect(items[0]).toContain('Rp 16.798.000');
    expect(items[1]).toContain('Rp 19.056.910');
    expect(items[2]).toMatch(/Rp 2\.258\.910/);
    expect(within(list).getAllByRole('listitem')[2].getAttribute('data-tone')).toBe('warn');
    for (const w of WALLETS) expect(row(w.name).getAttribute('aria-expanded')).toBe('false');
  });

  it('persamaan saldo tertutup bawaan; dibuka per wallet dan menutup ke saldo', () => {
    renderPanel();
    expect(screen.queryByText('Awal')).toBeNull();
    fireEvent.click(row('Seabank'));
    const dl = document.querySelector('dl') as HTMLElement;
    const pairs = [...dl.querySelectorAll('div')].map((d) => norm(d.textContent));
    expect(pairs).toEqual(['Awal3.986.570', 'Masuk+2.159', 'Keluar−14.582.200', 'Transfer+13.950.709', 'Saldo3.357.238']);
    // 3.986.570 + 2.159 − 14.582.200 + 13.950.709 = 3.357.238
    expect(3_986_570 + 2_159 - 14_582_200 + 13_950_709).toBe(3_357_238);
    fireEvent.click(row('Seabank'));
    expect(document.querySelector('dl')).toBeNull();
  });

  it('wallet tanpa transfer tak menampilkan baris Transfer; transfer keluar bertanda minus', () => {
    renderPanel();
    fireEvent.click(row('Elektronik'));
    expect(screen.queryByText('Transfer')).toBeNull();
    fireEvent.click(row('Tunai'));
    expect(screen.getByText('−325.000')).toBeTruthy();
    expect(screen.getByText('4.262.000', { selector: 'dd' })).toBeTruthy();
  });

  it('bulan lalu dan wallet milik seluruh usaha tak menampilkan saldo awal', () => {
    renderPanel({ showOpening: false });
    fireEvent.click(row('Seabank'));
    expect(screen.queryByText('Awal')).toBeNull();
    expect(screen.getByText('Saldo')).toBeTruthy();
  });

  it('tampilan semua cabang: wallet bersama tanpa saldo awal dan diberi catatan', () => {
    renderPanel({ orgWide: true });
    expect(screen.getByText('cabang ini + bersama')).toBeTruthy();
    fireEvent.click(row('Seabank'));
    expect(screen.queryByText('Awal')).toBeNull();
    expect(screen.getByText('mutasi cabang ini')).toBeTruthy();
  });

  it('Lihat transaksi menyaring wallet; saat tersaring tombolnya melepas saringan', () => {
    const props = renderPanel();
    fireEvent.click(row('Seabank'));
    fireEvent.click(screen.getByRole('button', { name: 'Lihat transaksi' }));
    expect(props.onPickWallet).toHaveBeenCalledWith('sea');
  });

  it('wallet tersaring: tombolnya melepas saringan', () => {
    const props = renderPanel({ filteredWalletId: 'sea' });
    fireEvent.click(row('Seabank'));
    fireEvent.click(screen.getByRole('button', { name: 'Semua wallet' }));
    expect(props.onPickWallet).toHaveBeenCalledWith('sea');
  });

  it('di luar arus kas: satu baris tertutup, tanpa jumlah gabungan arah berbeda; terbuka memuat tanda dan penjelasan', () => {
    renderPanel();
    const toggle = screen.getByRole('button', { name: /Di luar arus kas bulan ini/ });
    expect(toggle.textContent).toContain('3 kategori');
    expect(toggle.textContent).not.toContain('296.059');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByText('+Rp 2.359')).toBeTruthy();
    expect(screen.getByText('−Rp 260.700')).toBeTruthy();
    expect(screen.getByText('−Rp 33.000')).toBeTruthy();
    expect(screen.getByText(/tidak dihitung dalam pemasukan, pengeluaran, atau arus kas bersih/)).toBeTruthy();
  });

  it('tanpa arus non-operasional: baris itu tak ada', () => {
    renderPanel({ outside: [] });
    expect(screen.queryByText('Di luar arus kas bulan ini')).toBeNull();
  });

  it('wallet belum siap: catatan menggantikan total dan wallet, angka bulan tetap tampil', () => {
    renderPanel({ walletsNote: <p>Belum ada wallet.</p>, wallets: [] });
    expect(screen.getByText('Belum ada wallet.')).toBeTruthy();
    expect(screen.queryByText('Total saldo')).toBeNull();
    expect(screen.getByRole('list', { name: 'Ringkasan bulan yang dilihat' })).toBeTruthy();
  });

  it('angka Desember cocok dengan fungsi hitung: Pemasukan, Pengeluaran, Arus Kas Bersih', () => {
    const s = summarize(INCOMES, EXPENSES);
    expect(s).toEqual({ income: 16_798_000, expense: 19_056_910, net: -2_258_910 });
  });
});
