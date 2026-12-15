import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Sale, Service, ServiceSparepart } from '@/data/types';
import { zeroCostItems, type ZeroCostSummary } from '@/lib/business/reports';
import { id as idDict } from '@/i18n/id';
import pageTsx from './ReportsPage.tsx?raw';
import { ZeroCostPanel } from './ReportsPage';

/**
 * L-106 (P54): kartu "Laba mungkin lebih tinggi dari kenyataan" di Laporan. Contoh: Desember 2026,
 * Kabel flexi A12 dan LCD A12 bermodal Rp 0 di tiket dan penjualan, "LCD luar" dibeli di luar tanpa harga,
 * Charger 65W modalnya baru diisi. Tanpa baris bermodal Rp 0 kartu tidak ada.
 */
const stok = [
  { id: 'k1', name: 'Kabel flexi A12', costPrice: 0 },
  { id: 'l1', name: 'LCD A12', costPrice: 0 },
  { id: 'c1', name: 'Charger 65W', costPrice: 40000 },
];
const baris = (itemId: string | null, name: string, kind: 'inventory' | 'manual' = 'inventory'): ServiceSparepart => ({
  itemId,
  name,
  qty: 1,
  costPrice: 0,
  sellPrice: 100000,
  deducted: true,
  kind,
});
const tiket = (id: string, spareparts: ServiceSparepart[]) => ({ id, spareparts }) as Service;
const jual = (id: string, itemId: string, name: string) =>
  ({ id, voided: false, lines: [{ itemId, name, qty: 1, sellPrice: 100000, costPrice: 0 }] }) as Sale;

const tampil = (summary: ZeroCostSummary) =>
  render(
    <MemoryRouter>
      <ZeroCostPanel summary={summary} />
    </MemoryRouter>,
  );
afterEach(cleanup);

describe('kartu peringatan laba mungkin terlalu tinggi', () => {
  const summary = zeroCostItems(
    [
      tiket('T1', [baris('k1', 'Kabel flexi A12'), baris('l1', 'LCD A12')]),
      tiket('T2', [baris('k1', 'Kabel flexi A12')]),
      tiket('T3', [baris(null, 'LCD luar', 'manual')]),
    ],
    [jual('S1', 'k1', 'Kabel flexi A12'), jual('S2', 'c1', 'Charger 65W')],
    stok,
  );

  it('menyebut jumlah tiket dan penjualan yang terkena serta barangnya', () => {
    tampil(summary);
    expect(screen.getByText(idDict['reports.nolModalJudul'])).toBeTruthy();
    expect(screen.getByText('3 tiket dan 2 penjualan memakai barang bermodal Rp 0.')).toBeTruthy();
    expect(screen.getByText(idDict['reports.nolModalCatatan'])).toBeTruthy();
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual([
      'Kabel flexi A122 tiket · 1 penjualan',
      'Charger 65W · modal sudah diisi1 penjualan',
      'LCD A121 tiket',
      'LCD luar · pembelian luar1 tiket',
    ]);
  });

  it('hanya barang yang modalnya masih Rp 0 menjadi tautan ke Kasir & Stok', () => {
    tampil(summary);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Kabel flexi A12', 'LCD A12']);
    expect(links.every((a) => a.getAttribute('href') === '/pos?stock=nocost')).toBe(true);
  });

  it('kalimat menyesuaikan: hanya tiket, atau hanya penjualan', () => {
    tampil(zeroCostItems([tiket('T1', [baris('k1', 'Kabel flexi A12')])], [], stok));
    expect(screen.getByText('1 tiket memakai barang bermodal Rp 0.')).toBeTruthy();
    cleanup();
    tampil(zeroCostItems([], [jual('S1', 'k1', 'Kabel flexi A12')], stok));
    expect(screen.getByText('1 penjualan memakai barang bermodal Rp 0.')).toBeTruthy();
  });

  it('tanpa baris bermodal Rp 0: tidak ada kartu dan tidak ada pesan kosong', () => {
    const { container } = tampil(zeroCostItems([], [], stok));
    expect(container.innerHTML).toBe('');
  });

  it('lima barang tampil dulu; "Lihat semua (6)" membuka sisanya dan bisa ditutup lagi', () => {
    const banyak = Array.from({ length: 6 }, (_, n) => ({ id: `b${n}`, name: `Barang ${n}`, costPrice: 0 }));
    const s = zeroCostItems(
      banyak.map((b, n) => tiket(`T${n}`, [baris(b.id, b.name)])),
      [],
      banyak,
    );
    tampil(s);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Lihat semua (6)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: idDict['reports.nolModalTop'] }));
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });

  it('lima barang atau kurang: tanpa tombol Lihat semua', () => {
    tampil(summary);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('terpasang di tab Ringkasan di bawah Laba Rugi, menunggu semua kueri, tanpa media query', () => {
    expect(pageTsx).toMatch(/<ZeroCostPanel summary=\{zeroCost\} \/>/);
    expect(pageTsx.indexOf('<ZeroCostPanel summary')).toBeGreaterThan(pageTsx.indexOf("t('reports.plTitle')"));
    expect(pageTsx.indexOf('<ZeroCostPanel summary')).toBeLessThan(pageTsx.indexOf('Target bulanan dari Pengaturan'));
    expect(pageTsx).toContain('reportPending ? NO_ZERO_COST : zeroCostItems(pickedUpQuery.data, fSales, inventory)');
    const body = pageTsx.slice(pageTsx.indexOf('export function ZeroCostPanel'), pageTsx.indexOf('function Metric({'));
    expect(body).not.toMatch(/@media|max-\w+:/);
  });
});
