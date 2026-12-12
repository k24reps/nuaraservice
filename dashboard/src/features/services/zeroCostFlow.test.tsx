import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import type { Employee, Service, ServiceHistoryEntry, Wallet } from '@/data/types';
import { useSessionStore } from '@/stores/session';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';
import migration from '../../../supabase/migrations/0123_zero_cost_reason.sql?raw';
import statusModalTsx from './StatusModal.tsx?raw';
import { StatusModal } from './StatusModal';
import { ZeroCostReasonDialog } from './ZeroCostReasonDialog';

/**
 * L-101 (P48): alasan wajib untuk Lunas dengan biaya final Rp 0. Dialog dirender dan dipakai
 * seperti oleh Admin Sari; yang diperiksa isi tiket di repository. Penegakan di server dibuktikan
 * uji-0123 (PostgreSQL 16 lokal). Contoh: FM-0214 Bu Rina, ganti kabel, biaya final Rp 0.
 */
const ORG = 'o1';
const sari = { id: 'e2', name: 'Sari Dewi', role: 'admin' } as unknown as Employee;

const hist = (status: ServiceHistoryEntry['status'], at: string): ServiceHistoryEntry => ({
  at,
  status,
  by: '',
  byName: 'Uji',
  note: '',
  internal: false,
});

const rina = (over: Partial<Service> = {}): Service => ({
  id: 's-rina',
  orgId: ORG,
  outletId: null,
  serviceNo: 'FM-0214',
  customerId: '',
  customerName: 'Bu Rina',
  customerPhone: '',
  category: 'Laptop',
  device: 'Asus X441',
  complaint: 'Kabel charger putus',
  accessories: '',
  status: 'selesai',
  technicianId: null,
  technicianName: 'Rizal Pratama',
  estimateCost: 0,
  finalCost: 0,
  downPayment: 0,
  spareparts: [],
  warrantyServiceUntil: '2027-01-01',
  warrantyPartsUntil: null,
  pickedUp: false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: [
    hist('diterima', '2026-12-08T03:00:00.000Z'),
    hist('konfirmasi', '2026-12-09T03:00:00.000Z'),
    hist('pengerjaan', '2026-12-10T03:00:00.000Z'),
    hist('selesai', '2026-12-11T03:00:00.000Z'),
  ],
  archived: false,
  createdAt: '2026-12-08T03:00:00.000Z',
  updatedAt: '2026-12-11T03:00:00.000Z',
  deletedAt: null,
  ...over,
});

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

const stored = async () => (await repository.get('services', 's-rina')) as Service;
const wrap = (ui: ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

beforeEach(async () => {
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
  useSessionStore.setState({ currentEmployee: sari });
  await repository.put('wallets', kas);
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({ currentEmployee: null });
  resetRepository();
});

describe('dialog alasan Biaya final Rp 0', () => {
  it('tanpa alasan: pesan di bawah judul dan tidak melanjutkan; dengan alasan: melanjutkan dengan teks bersih', async () => {
    const confirmed: string[] = [];
    render(<ZeroCostReasonDialog open onCancel={() => {}} onConfirm={(r) => confirmed.push(r)} />);
    expect(await screen.findByText('Biaya final Rp 0?')).toBeTruthy();
    expect(screen.getByText('Tiket tercatat gratis: tidak ada tagihan dan tidak ada pemasukan. Tulis alasannya.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ya, gratis' }));
    expect(await screen.findByText('Isi alasan biaya Rp 0.')).toBeTruthy();
    expect(confirmed).toEqual([]);

    fireEvent.change(screen.getByLabelText('Alasan (wajib)'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ya, gratis' }));
    expect(confirmed).toEqual([]);

    fireEvent.change(screen.getByLabelText('Alasan (wajib)'), { target: { value: '  perbaikan ulang tanpa biaya ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ya, gratis' }));
    expect(confirmed).toEqual(['perbaikan ulang tanpa biaya']);
  });
});

describe('serah Lunas Rp 0 lewat StatusModal', () => {
  const open = (svc: Service) =>
    render(wrap(<StatusModal open onClose={() => {}} service={svc} onSaved={() => {}} handover />));

  it('tanpa alasan tiket tetap Selesai; dengan alasan: Lunas, alasan di entri internal TERAKHIR sebelum tanda ambil', async () => {
    await repository.put('services', rina());
    open(rina());
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Lunas & serahkan/ }));
    });
    expect(await screen.findByText('Biaya final Rp 0?')).toBeTruthy();

    // Tanpa alasan: dialog menahan, tiket tak berubah.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ya, gratis' }));
    });
    expect(await screen.findByText('Isi alasan biaya Rp 0.')).toBeTruthy();
    expect((await stored()).status).toBe('selesai');

    fireEvent.change(screen.getByLabelText('Alasan (wajib)'), { target: { value: 'ganti kabel, perbaikan ulang tanpa biaya' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ya, gratis' }));
    });
    await waitFor(async () => expect((await stored()).status).toBe('lunas'));
    const after = await stored();
    expect(after.finalCost).toBe(0);
    const h = after.history ?? [];
    const lunasAt = h.findIndex((e) => e.status === 'lunas');
    const zero = h.findIndex((e) => e.reason === 'Ganti kabel, perbaikan ulang tanpa biaya');
    expect(lunasAt).toBeGreaterThan(-1);
    expect(zero).toBeGreaterThan(lunasAt);
    expect(h[zero].internal).toBe(true);
    expect(h[zero].note).toBe('Biaya final Rp 0: Ganti kabel, perbaikan ulang tanpa biaya');
    // Tidak ada pemasukan: tiket gratis.
    expect(await repository.list('incomes')).toHaveLength(0);
  });

  it('tiket klaim garansi Rp 0 langsung Lunas tanpa dialog alasan', async () => {
    const klaim = rina({ warrantyClaimOf: 's-asli' });
    await repository.put('services', klaim);
    open(klaim);
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Lunas & serahkan/ }));
    });
    await waitFor(async () => expect((await stored()).status).toBe('lunas'));
    expect(screen.queryByText('Biaya final Rp 0?')).toBeNull();
    expect(((await stored()).history ?? []).some((e) => e.reason)).toBe(false);
  });
});

describe('Koreksi Biaya ke Rp 0', () => {
  const lunas = () =>
    rina({
      status: 'lunas',
      finalCost: 250_000,
      history: [...(rina().history ?? []), hist('lunas', '2026-12-11T05:00:00.000Z')],
    });

  it('kolom alasan muncul hanya saat nominal baru Rp 0; tanpa alasan tak tersimpan, dengan alasan tersimpan dan uang kembali', async () => {
    await repository.put('services', lunas());
    // Di aplikasi daftar wallet sudah ada di cache saat modal dibuka; di tes, buka setelah termuat
    // supaya wallet bawaan terpilih.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const modal = (open: boolean) => (
      <QueryClientProvider client={client}>
        <StatusModal open={open} onClose={() => {}} service={lunas()} onSaved={() => {}} initialMode="koreksi" />
      </QueryClientProvider>
    );
    const { rerender } = render(modal(false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    rerender(modal(true));
    const nominal = await screen.findByLabelText('Biaya final (koreksi)');
    expect(screen.queryByLabelText('Alasan (wajib)')).toBeNull();

    fireEvent.change(nominal, { target: { value: '100000' } });
    expect(screen.queryByLabelText('Alasan (wajib)')).toBeNull();

    fireEvent.change(nominal, { target: { value: '0' } });
    const alasan = await screen.findByLabelText('Alasan (wajib)');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Perbarui Biaya' }));
    });
    expect((await stored()).finalCost).toBe(250_000);

    fireEvent.change(alasan, { target: { value: 'salah catat, unit digratiskan' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Perbarui Biaya' }));
    });
    await waitFor(async () => expect((await stored()).finalCost).toBe(0));
    const last = ((await stored()).history ?? []).at(-1)!;
    expect(last.reason).toBe('Salah catat, unit digratiskan');
    expect(last.internal).toBe(true);
    expect(((await repository.get('wallets', 'w1')) as Wallet).balance).toBe(750_000);
  });
});

describe('bunyi dan cermin klien-server', () => {
  it('teks yang disetujui Pemilik (P48.4), id dan en', () => {
    expect(idDict['serviceStatus.zeroTitle']).toBe('Biaya final Rp 0?');
    expect(idDict['serviceStatus.zeroMsgReason']).toBe(
      'Tiket tercatat gratis: tidak ada tagihan dan tidak ada pemasukan. Tulis alasannya.',
    );
    expect(idDict['serviceStatus.zeroReason']).toBe('Alasan (wajib)');
    expect(idDict['serviceStatus.zeroReasonPh']).toBe('mis. perbaikan ulang tanpa biaya');
    expect(idDict['serviceStatus.zeroReasonRequired']).toBe('Isi alasan biaya Rp 0.');
    expect(idDict['serviceStatus.zeroHistoryNote']).toBe('Biaya final Rp 0: {reason}');
    expect(idDict['serviceStatus.zeroOk']).toBe('Ya, gratis');
    for (const k of ['zeroMsgReason', 'zeroReason', 'zeroReasonPh', 'zeroReasonRequired', 'zeroHistoryNote'] as const) {
      expect(enDict[`serviceStatus.${k}`], k).toBeTruthy();
    }
  });

  it('pesan server 0123 sama dengan pesan galat di form, supaya penolakan server terbaca sama', () => {
    expect(migration).toContain(`raise exception '${idDict['serviceStatus.zeroReasonRequired']}'`);
  });

  it('pemicu 0123: hanya perpindahan MENUJU Lunas Rp 0, klaim garansi dikecualikan, tanpa JWT bebas, tanpa kolom baru', () => {
    expect(migration).toContain('create trigger services_validate_zero_cost');
    expect(migration).toContain('before update on services');
    expect(migration).toContain("new.status::text = 'lunas'");
    expect(migration).toContain('coalesce(new.final_cost, 0) = 0');
    expect(migration).toContain('new.warranty_claim_of is null');
    expect(migration).toContain("old.status::text <> 'lunas' or coalesce(old.final_cost, 0) <> 0");
    expect(migration).toContain("new.history -> -1 ->> 'reason'");
    expect(migration).toContain('auth.uid() is null');
    expect(migration).not.toMatch(/alter table|add column/i);
  });

  it('StatusModal: dialog alasan hanya saat melunasi, konfirmasi lama untuk Selesai; entri alasan paling akhir', () => {
    expect(statusModalTsx).toContain('open={confirmZeroCost && paying}');
    expect(statusModalTsx).toContain('open={confirmZeroCost && !paying}');
    expect(statusModalTsx).toContain('settlesAtZero({ cost, paying, warrantyClaimOf: service.warrantyClaimOf })');
    expect(statusModalTsx).toContain('correctsToZero(');
    // Express: entri alasan sesudah entri Lunas di settleHistory; bukan di entri Selesai.
    expect(statusModalTsx).toContain('...(zeroEntry && !(express && paying) ? [zeroEntry] : [])');
    expect(statusModalTsx).toContain('...(zeroEntry ? [zeroEntry] : []),\n          ]');
  });
});
