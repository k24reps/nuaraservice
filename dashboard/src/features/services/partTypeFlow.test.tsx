import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import { addServiceModalLine } from '@/data/serviceParts';
import type { Employee, InventoryItem, Service, ServiceSparepart, Wallet } from '@/data/types';
import { useSessionStore } from '@/stores/session';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';
import migration from '../../../supabase/migrations/0124_modal_part_type.sql?raw';
import supabaseClient from '@/data/supabase-client.ts?raw';
import detailPageTsx from './ServiceDetailPage.tsx?raw';
import pickerTsx from './SparepartPickerModal.tsx?raw';
import { SparepartPickerModal } from './SparepartPickerModal';
import type { ModalDadakanInput } from '@/lib/business/services';

/**
 * L-102 (P49): jenis part pada Pembelian Luar. Form dirender dan dipakai seperti oleh Admin Sari; yang
 * diperiksa isi yang sampai ke penyimpanan. Penegakan dan perilaku server dibuktikan uji-0124
 * (PostgreSQL 16 lokal). Contoh: tiket FM-0231, "Beli LCD Samsung A52" Rp 450.000 berjenis LCD.
 */
const ORG = 'o1';
const sari = { id: 'e2', name: 'Sari Dewi', role: 'admin' } as unknown as Employee;

const kas: Wallet = {
  id: 'w1',
  orgId: ORG,
  outletId: null,
  name: 'Tunai',
  balance: 1_000_000,
  sortOrder: 0,
  isCash: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

const stokLcd: InventoryItem = {
  id: 'i1',
  orgId: ORG,
  outletId: null,
  name: 'LCD Samsung A52',
  category: 'LCD',
  sku: 'LCD-A52',
  stock: 3,
  minStock: 1,
  costPrice: 300_000,
  sellPrice: 450_000,
  supplierId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
} as InventoryItem;

const manualLine = (over: Partial<ServiceSparepart>): ServiceSparepart => ({
  itemId: null,
  name: 'Beli baterai',
  qty: 1,
  costPrice: 100_000,
  sellPrice: 0,
  deducted: false,
  kind: 'manual',
  ...over,
});

const tiket = (over: Partial<Service> = {}): Service => ({
  id: 's-231',
  orgId: ORG,
  outletId: null,
  serviceNo: 'FM-0231',
  customerId: '',
  customerName: 'Bu Rina',
  customerPhone: '',
  category: 'HP / Smartphone',
  device: 'Samsung Galaxy A52',
  complaint: 'Layar pecah',
  accessories: '',
  status: 'pengerjaan',
  technicianId: null,
  technicianName: '',
  estimateCost: 0,
  finalCost: 0,
  downPayment: 0,
  spareparts: [],
  warrantyServiceUntil: null,
  warrantyPartsUntil: null,
  pickedUp: false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: [],
  archived: false,
  createdAt: '2026-12-08T03:00:00.000Z',
  updatedAt: '2026-12-08T03:00:00.000Z',
  deletedAt: null,
  ...over,
});

const wrap = (ui: ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

beforeEach(async () => {
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
  useSessionStore.setState({ currentEmployee: sari });
  await repository.put('wallets', kas);
  await repository.put('inventory', stokLcd);
  // Tiket lain yang sudah punya pembelian luar berjenis "Baterai": sumber saran dan ejaan baku.
  await repository.put('services', tiket({ id: 's-200', serviceNo: 'FM-0200', spareparts: [manualLine({ partType: 'Baterai' })] }));
  await repository.put('services', tiket());
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({ currentEmployee: null });
  resetRepository();
});

describe('tab Pembelian Luar di pemilih part', () => {
  const saved: ModalDadakanInput[] = [];
  const open = () =>
    render(
      wrap(
        <SparepartPickerModal
          open
          onClose={() => {}}
          existingItemIds={[]}
          onPick={() => {}}
          modalDadakan={{
            wallets: [kas],
            defaultWalletId: 'w1',
            onSave: async (input) => {
              saved.push(input);
              return true;
            },
          }}
        />,
      ),
    );

  const toTab = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /Pembelian Luar/ }));
    return screen.findByLabelText('Jenis part');
  };
  const fill = () => {
    fireEvent.change(screen.getByLabelText('Keterangan pembelian'), { target: { value: 'Beli LCD Samsung A52' } });
    fireEvent.change(screen.getByLabelText('Harga beli'), { target: { value: '450000' } });
  };
  const submit = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan Pembelian' }));
    });
  };

  beforeEach(() => {
    saved.length = 0;
  });

  it('kolom "Jenis part" wajib: kosong tak menyimpan, terisi menyimpan dengan ejaan baku', async () => {
    open();
    const jenis = await toTab();
    fill();

    await submit();
    expect(saved).toEqual([]);

    fireEvent.change(jenis, { target: { value: '   ' } });
    await submit();
    expect(saved).toEqual([]);

    // Diketik huruf kecil; "LCD" sudah baku dari kategori Stok.
    fireEvent.change(jenis, { target: { value: 'lcd' } });
    await submit();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: 'Beli LCD Samsung A52', partType: 'LCD', amount: 450_000, walletId: 'w1' });
  });

  it('chip saran memuat kategori Stok dan jenis dari pembelian luar sebelumnya; mengetuknya mengisi kolom', async () => {
    open();
    const jenis = (await toTab()) as HTMLInputElement;
    expect(await screen.findByText('Jenis part sebelumnya:')).toBeTruthy();
    const baterai = await screen.findByRole('button', { name: 'Baterai' });
    expect(screen.getByRole('button', { name: 'LCD' })).toBeTruthy();

    fireEvent.click(baterai);
    expect(jenis.value).toBe('Baterai');
    // Yang sudah persis seperti isian tidak ditawarkan lagi.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Baterai' })).toBeNull());
  });

  it('jenis dari pembelian luar sebelumnya menjadi ejaan baku ("baterai" menjadi "Baterai")', async () => {
    open();
    const jenis = await toTab();
    await screen.findByRole('button', { name: 'Baterai' });
    fill();
    fireEvent.change(jenis, { target: { value: 'baterai' } });
    await submit();
    expect(saved[0].partType).toBe('Baterai');
  });

  it('sesudah tersimpan, kolom jenis dikosongkan untuk pembelian berikutnya', async () => {
    open();
    const jenis = (await toTab()) as HTMLInputElement;
    fill();
    fireEvent.change(jenis, { target: { value: 'LCD' } });
    await submit();
    await waitFor(() => expect(jenis.value).toBe(''));
  });
});

describe('simpan Pembelian Luar (jalur lokal)', () => {
  it('baris tiket membawa jenis part; uang dan pengeluaran tercatat seperti biasa', async () => {
    await addServiceModalLine(tiket(), { name: 'Beli LCD Samsung A52', partType: 'LCD', amount: 450_000, walletId: 'w1' });
    const svc = (await repository.get('services', 's-231')) as Service;
    expect(svc.spareparts).toHaveLength(1);
    expect(svc.spareparts[0]).toMatchObject({ kind: 'manual', name: 'Beli LCD Samsung A52', partType: 'LCD', costPrice: 450_000 });
    expect(((await repository.get('wallets', 'w1')) as Wallet).balance).toBe(550_000);
    const expenses = await repository.list('expenses');
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ category: 'Sparepart', amount: 450_000 });
  });
});

describe('cermin klien-server dan bentuk sumber', () => {
  it('teks yang disetujui Pemilik (P49), id dan en', () => {
    expect(idDict['serviceDetail.modalPartType']).toBe('Jenis part');
    expect(idDict['serviceDetail.modalPartTypeRequired']).toBe('Isi jenis part.');
    expect(idDict['reports.partPembelianLuar']).toBe('pembelian luar');
    expect(idDict['reports.partBelumDigolongkan']).toBe('Belum digolongkan');
    for (const k of [
      'serviceDetail.modalPartType',
      'serviceDetail.modalPartTypePh',
      'serviceDetail.modalPartTypeSuggest',
      'serviceDetail.modalPartTypeRequired',
      'reports.partPembelianLuar',
      'reports.partBelumDigolongkan',
    ] as const) {
      expect(enDict[k], k).toBeTruthy();
    }
  });

  it('migrasi 0124: versi lama dibuang, parameter baru bernilai awal, jenis lama dipertahankan saat null', () => {
    expect(migration).toContain('drop function if exists add_service_modal(uuid, uuid, text, numeric, uuid);');
    expect(migration).toContain('drop function if exists update_service_modal(uuid, uuid, uuid, text, numeric, uuid);');
    expect(migration).toContain("p_part_type text default ''");
    expect(migration).toContain('p_part_type text default null');
    expect(migration).toContain('when p_part_type is null then sp');
    expect(migration).toContain("when v_part = '' then sp - 'partType'");
    expect(migration).toContain("left(btrim(regexp_replace(coalesce(p_part_type, ''), '\\s+', ' ', 'g')), 60)");
    expect(migration).toMatch(/grant execute on function add_service_modal\(uuid, uuid, text, numeric, uuid, text\) to authenticated;/);
    expect(migration).toMatch(/grant execute on function update_service_modal\(uuid, uuid, uuid, text, numeric, uuid, text\) to authenticated;/);
    // Jenis wajib hanya di form: server tak menolak jenis kosong.
    expect(migration).not.toMatch(/raise exception 'Isi jenis part/);
  });

  it('klien mengirim jenis ke RPC; ubah tanpa jenis tidak mengirim p_part_type', () => {
    expect(supabaseClient).toContain("p_part_type: args.partType ?? '',");
    expect(supabaseClient).toContain('...(args.partType !== undefined ? { p_part_type: args.partType } : {}),');
  });

  it('detail tiket dan pemilih part memakai kolom jenis yang sama dan menyimpan ejaan baku', () => {
    for (const src of [detailPageTsx, pickerTsx]) {
      expect(src).toContain('<PartTypeField');
      expect(src).toContain('partTypes.canonical(');
    }
    // Ubah (lokal dan cloud) membawa jenis ke baris dan ke RPC.
    expect(detailPageTsx).toContain('          partType,\n        });');
    expect(detailPageTsx).toContain('        walletId: modalWalletId,\n        partType,\n      };');
    // Saran hanya dimuat saat form terbuka (detail tiket selalu terpasang).
    expect(detailPageTsx).toContain('usePartTypes(modalFormOpen, modalPartType)');
  });
});
