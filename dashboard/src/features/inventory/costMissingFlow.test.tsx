import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { createRef, type ReactElement } from 'react';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import type { Employee, InventoryItem } from '@/data/types';
import { useSessionStore } from '@/stores/session';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';
import { PosCatalog } from '@/features/pos/PosCatalog';
import { InventoryModal } from './InventoryModal';
import posCatalogTsx from '@/features/pos/PosCatalog.tsx?raw';
import modalTsx from './InventoryModal.tsx?raw';

/**
 * L-103 (P50): barang bermodal Rp 0 ditandai "Modal belum diisi" di Kasir & Stok dan form barang, hanya untuk
 * Pemilik dan Admin. Contoh: 14 barang di konter, "LCD iPhone 12" (stok 2, jual Rp 1.200.000) bermodal Rp 0
 * sedang "Kabel flexi power Oppo" bermodal Rp 20.000. Tanpa migrasi; laba lama tak tersentuh.
 */
const ORG = 'o1';
const sari = { id: 'e2', name: 'Sari Dewi', role: 'admin' } as unknown as Employee;
const rudi = { id: 'e3', name: 'Rudi', role: 'karyawan' } as unknown as Employee;

const barang = (over: Partial<InventoryItem>): InventoryItem =>
  ({
    id: 'i1',
    orgId: ORG,
    outletId: null,
    name: 'LCD iPhone 12',
    category: 'Layar',
    sku: null,
    stock: 2,
    minStock: 1,
    costPrice: 0,
    sellPrice: 1_200_000,
    supplierId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...over,
  }) as InventoryItem;

const lcd = barang({});
const flexi = barang({ id: 'i2', name: 'Kabel flexi power Oppo', category: 'Kabel', costPrice: 20_000, sellPrice: 60_000 });

const wrap = (ui: ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);

const ready = { loading: false, error: null, refetch: () => {} };
const katalog = (inventory: InventoryItem[]) => (
  <PosCatalog inventory={inventory} inventoryLoad={ready} searchRef={createRef()} finePointer={false} onAdd={() => {}} />
);
const kartu = (nama: string) => screen.getByText(nama).closest('article') as HTMLElement;
// Sel di strip ringkasan (grup "Saring menurut keadaan stok"); chip di dalam kartu bukan sel.
const strip = () => within(screen.getByRole('group', { name: idDict['pos.stockFilterAria'] }));
const sel = () => strip().queryByRole('button', { name: /Modal belum diisi/ });

beforeEach(() => {
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
  useSessionStore.setState({ currentEmployee: sari });
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({ currentEmployee: null });
  resetRepository();
});

describe('Kasir & Stok: chip dan saringan "Modal belum diisi"', () => {
  it('Admin: chip hanya di kartu bermodal Rp 0, dan sel strip menghitungnya', () => {
    render(wrap(katalog([lcd, flexi])));
    expect(within(kartu('LCD iPhone 12')).getByText('Modal belum diisi')).toBeTruthy();
    expect(within(kartu('Kabel flexi power Oppo')).queryByText('Modal belum diisi')).toBeNull();
    expect(sel()?.textContent).toContain('1');
  });

  it('karyawan (kasir/Teknisi) tidak melihat chip maupun sel: modal bukan urusannya (F-09.8)', () => {
    useSessionStore.setState({ currentEmployee: rudi });
    render(wrap(katalog([lcd, flexi])));
    expect(screen.queryByText('Modal belum diisi')).toBeNull();
    expect(sel()).toBeNull();
  });

  it('mengetuk sel menyaring ke barang bermodal Rp 0; mengetuk lagi kembali ke Semua', () => {
    render(wrap(katalog([lcd, flexi])));
    fireEvent.click(sel()!);
    expect(screen.queryByText('Kabel flexi power Oppo')).toBeNull();
    expect(screen.getByText('LCD iPhone 12')).toBeTruthy();
    fireEvent.click(sel()!);
    expect(screen.getByText('Kabel flexi power Oppo')).toBeTruthy();
  });

  it('tanpa barang bermodal Rp 0, selnya tak ada', () => {
    render(wrap(katalog([flexi])));
    expect(sel()).toBeNull();
  });

  it('modal barang terakhir terisi saat saringan aktif: sel hilang dan daftar kembali ke Semua', () => {
    const { rerender } = render(wrap(katalog([lcd, flexi])));
    fireEvent.click(sel()!);
    expect(screen.queryByText('Kabel flexi power Oppo')).toBeNull();
    rerender(wrap(katalog([{ ...lcd, costPrice: 850_000 }, flexi])));
    expect(sel()).toBeNull();
    expect(screen.getByText('LCD iPhone 12')).toBeTruthy();
    expect(screen.getByText('Kabel flexi power Oppo')).toBeTruthy();
    // Barang baru bermodal Rp 0 sesudahnya tidak menyaring daftar diam-diam.
    rerender(wrap(katalog([{ ...lcd, costPrice: 850_000 }, flexi, barang({ id: 'i3', name: 'Konektor charger' })])));
    expect(screen.getByText('Kabel flexi power Oppo')).toBeTruthy();
  });
});

describe('Form barang: petunjuk modal Rp 0 (peringatan saja)', () => {
  const buka = (editing: InventoryItem | null, onClose = () => {}) =>
    render(wrap(<InventoryModal open onClose={onClose} editing={editing} categories={['Layar']} />));

  it('barang bermodal Rp 0: petunjuk tampil di bawah Harga Modal', () => {
    buka(lcd);
    expect(screen.getByText(idDict['inventory.costMissingHint'])).toBeTruthy();
  });

  it('modal terisi: tidak ada petunjuk, dan hilang begitu modal diketik', () => {
    buka(flexi);
    expect(screen.queryByText(idDict['inventory.costMissingHint'])).toBeNull();
    cleanup();
    buka(lcd);
    fireEvent.change(screen.getByPlaceholderText('60.000'), { target: { value: '850000' } });
    expect(screen.queryByText(idDict['inventory.costMissingHint'])).toBeNull();
  });

  it('barang baru dengan modal kosong tetap bisa disimpan (P50.2: bukan penolakan)', async () => {
    useSessionStore.setState({ currentEmployee: sari, org: { id: ORG } as never });
    const onClose = vi.fn();
    buka(null, onClose);
    fireEvent.change(screen.getByLabelText(idDict['inventory.namaSparepartProduk']), { target: { value: 'Kabel flexi power Oppo' } });
    fireEvent.change(screen.getByPlaceholderText('100.000'), { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: idDict['inventory.simpan'] }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = await repository.list('inventory');
    expect(saved).toHaveLength(1);
    expect(saved[0].costPrice).toBe(0);
  });
});

describe('teks dan cermin sumber', () => {
  it('kamus id/en memuat tiga teks baru dan bunyi yang disetujui Pemilik', () => {
    expect(idDict['inventory.statNoCost']).toBe('Modal belum diisi');
    expect(idDict['inventory.costMissingHint']).toBe('Modal belum diisi: laba barang ini terhitung penuh');
    expect(enDict['inventory.statNoCost']).toBeTruthy();
    expect(enDict['inventory.costMissingHint']).toBeTruthy();
  });

  it('chip dan sel dikunci ke Pemilik/Admin (isMgr) dan chip netral, bukan warna peringatan', () => {
    expect(posCatalogTsx).toMatch(/isMgr && needsCost\(item\)/);
    expect(posCatalogTsx).toMatch(/isMgr && summary\.noCost > 0/);
    expect(posCatalogTsx).toMatch(/<Badge variant="secondary"/);
  });

  it('form: petunjuk hanya saat modal bukan dari pembelian stok', () => {
    expect(modalTsx).toMatch(/const costMissing = !buying && parseRpInput\(costPrice\) <= 0;/);
  });
});
