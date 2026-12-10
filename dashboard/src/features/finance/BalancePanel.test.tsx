import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BalancePanel, type OutsideFlow } from './BalancePanel';
import { summarize, walletMovement } from '@/lib/business/finance';
import type { Income, Expense, Wallet, WalletTransfer } from '@/data/types';

/** Desember 2026 di toko Pemilik (L-94): angka yang dilihat Pemilik di layar produksi. */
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
    monthLabel: 'Desember 2026',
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
const cellOf = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
const openDetail = () => fireEvent.click(screen.getByRole('button', { name: 'Rincian saldo' }));
/** Sel satu baris tabel berdasarkan nama baris: pasangan label dan isi. */
const rowCells = (name: string) => {
  const row = screen.getAllByRole('row').find((r) => norm(within(r).queryByRole('rowheader')?.textContent ?? null).startsWith(name))!;
  return within(row)
    .getAllByRole('cell')
    .map((c) => `${c.getAttribute('data-label')}=${norm(c.textContent)}`);
};

describe('BalancePanel susunan B (L-94)', () => {
  it('strip: Total dan empat wallet sebagai sel; tiga angka bulan sebagai persamaan', () => {
    renderPanel();
    expect(screen.getByText('Rp 10.387.843')).toBeTruthy();
    expect(screen.getByText(/4 wallet/)).toBeTruthy();
    const strip = screen.getByRole('list', { name: 'Saldo per wallet' });
    expect(within(strip).getAllByRole('listitem')).toHaveLength(5);
    for (const w of WALLETS) expect(cellOf(w.name).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Rp 3.357.238')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Ringkasan bulan yang dilihat' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => norm(li.textContent))[0]).toContain('Rp 16.798.000');
    expect(norm(items[1].textContent)).toContain('Rp 19.056.910');
    expect(norm(items[2].textContent)).toMatch(/Rp 2\.258\.910/);
    expect(items[2].getAttribute('data-tone')).toBe('warn');
    expect(screen.getByText('Desember 2026')).toBeTruthy();
  });

  it('ketuk sel wallet menyaring Buku Kas; saat tersaring Total menjadi tombol "Semua wallet"', () => {
    const props = renderPanel();
    fireEvent.click(cellOf('Seabank'));
    expect(props.onPickWallet).toHaveBeenCalledWith('sea');
  });

  it('wallet tersaring: sel bertanda, ketuk Total melepas saringan', () => {
    const props = renderPanel({ filteredWalletId: 'sea' });
    expect(cellOf('Seabank').getAttribute('aria-pressed')).toBe('true');
    expect(cellOf('Elektronik').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Semua wallet' }));
    expect(props.onPickWallet).toHaveBeenCalledWith(null);
  });

  it('tanpa saringan Total bukan tombol', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Semua wallet' })).toBeNull();
  });

  it('Rincian saldo tertutup bila wadah sempit (jsdom: lebar 0); dibuka dan ditutup lewat tombolnya', () => {
    renderPanel();
    const toggle = screen.getByRole('button', { name: 'Rincian saldo' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('table')).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('wadah lebar: Rincian saldo terbuka sendiri', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1000 } as DOMRect);
    try {
      renderPanel();
      expect(screen.getByRole('button', { name: 'Rincian saldo' }).getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('table')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('tabel: angka Desember 2026 per wallet, tiap baris menutup ke Saldo', () => {
    renderPanel();
    openDetail();
    expect(rowCells('Seabank')).toEqual([
      'Awal=3.986.570',
      'Masuk=+2.159',
      'Keluar=−14.582.200',
      'Transfer=+13.950.709',
      'Saldo=3.357.238',
    ]);
    // 3.986.570 + 2.159 − 14.582.200 + 13.950.709 = 3.357.238
    expect(3_986_570 + 2_159 - 14_582_200 + 13_950_709).toBe(3_357_238);
    expect(rowCells('Elektronik')).toEqual(['Awal=383.000', 'Masuk=0', 'Keluar=−224.000', 'Transfer=–', 'Saldo=159.000']);
    expect(rowCells('Tunai')).toContain('Transfer=−325.000');
  });

  it('baris Total menjumlah kolom; transfer antar wallet saling meniadakan menjadi 0', () => {
    renderPanel();
    openDetail();
    expect(rowCells('Total')).toEqual([
      'Awal=12.938.094',
      'Masuk=+16.800.359',
      'Keluar=−19.350.610',
      'Transfer=0',
      'Saldo=10.387.843',
    ]);
    expect(12_938_094 + 16_800_359 - 19_350_610).toBe(10_387_843);
  });

  it('catatan kaki: masuk dan keluar di luar arus kas dinyatakan terpisah, tanpa jumlah gabungan', () => {
    renderPanel();
    openDetail();
    const note = norm(screen.getByText(/Masuk dan keluar di tabel ini/).textContent);
    expect(note).toContain('masuk Rp 2.359 (selisih kas lebih)');
    expect(note).toContain('keluar Rp 293.700 (kasbon karyawan Rp 260.700, peralatan & inventaris Rp 33.000)');
    expect(note).toContain('Tanpa itu angkanya sama dengan Pemasukan dan Pengeluaran di atas');
    expect(note).not.toContain('296.059');
    // Masuk tabel = Pemasukan + arus non-operasional masuk; keluar tabel = Pengeluaran + non-operasional keluar.
    expect(16_798_000 + 2_359).toBe(16_800_359);
    expect(19_056_910 + 293_700).toBe(19_350_610);
  });

  it('tanpa arus non-operasional: tak ada catatan kaki', () => {
    renderPanel({ outside: [] });
    openDetail();
    expect(screen.queryByText(/Masuk dan keluar di tabel ini/)).toBeNull();
  });

  it('bulan lalu: tanpa kolom Awal, kolom terakhir "Saldo sekarang"', () => {
    renderPanel({ showOpening: false, pastMonth: true });
    openDetail();
    expect(rowCells('Seabank')).toEqual(['Masuk=+2.159', 'Keluar=−14.582.200', 'Transfer=+13.950.709', 'Saldo sekarang=3.357.238']);
    expect(screen.getByRole('columnheader', { name: 'Saldo sekarang' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Awal' })).toBeNull();
  });

  it('tampilan semua cabang: wallet bersama tanpa saldo awal dan diberi catatan; Total Awal kosong', () => {
    renderPanel({ orgWide: true });
    expect(screen.getByText(/cabang ini \+ bersama/)).toBeTruthy();
    openDetail();
    expect(rowCells('Seabank')[0]).toBe('Awal=–');
    expect(rowCells('Total')[0]).toBe('Awal=–');
    expect(screen.getAllByText('mutasi cabang ini')).toHaveLength(WALLETS.length);
  });

  it('wallet belum siap: catatan menggantikan strip, angka bulan tetap tampil, tanpa tombol Rincian saldo', () => {
    renderPanel({ walletsNote: <p>Belum ada wallet.</p>, wallets: [] });
    expect(screen.getByText('Belum ada wallet.')).toBeTruthy();
    expect(screen.queryByText('Total saldo')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rincian saldo' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Ringkasan bulan yang dilihat' })).toBeTruthy();
  });

  it('angka Desember cocok dengan fungsi hitung: Pemasukan, Pengeluaran, Arus Kas Bersih', () => {
    const s = summarize(INCOMES, EXPENSES);
    expect(s).toEqual({ income: 16_798_000, expense: 19_056_910, net: -2_258_910 });
  });
});
