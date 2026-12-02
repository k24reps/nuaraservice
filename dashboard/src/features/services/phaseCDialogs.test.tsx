import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import type { Employee, Service, ServiceHistoryEntry } from '@/data/types';
import { useSessionStore } from '@/stores/session';
import { DiscountModal } from './DiscountModal';
import { HandoverModal } from './HandoverModal';
import { StepBackModal } from './StepBackModal';

/**
 * Tes PERILAKU dialog Fase C (L-83): dialog dirender dan dipakai seperti oleh Admin Sari, lalu yang
 * diperiksa adalah isi tiket di repository, bukan teks kode sumber. Melengkapi tes bentuk-sumber
 * (discountFlow, handoverFlow, stepBackFlow) yang tetap mengunci teks sesuai AFD. Penegakan di server
 * dibuktikan uji-0110, uji-0111, uji-0108 (PostgreSQL 16 lokal).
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

// HP Pak Budi (PRD contoh): biaya final Rp450.000, DP Rp100.000, sisa Rp350.000.
const budi = (over: Partial<Service> = {}): Service => ({
  id: 's-budi',
  orgId: ORG,
  outletId: null,
  serviceNo: 'NS-0001',
  customerId: '',
  customerName: 'Pak Budi',
  customerPhone: '',
  category: 'HP',
  device: 'Samsung A54',
  complaint: 'LCD pecah',
  accessories: '',
  status: 'selesai',
  technicianId: null,
  technicianName: 'Rizal Pratama',
  estimateCost: 450000,
  finalCost: 450000,
  downPayment: 100000,
  spareparts: [],
  warrantyServiceUntil: '2027-01-01',
  warrantyPartsUntil: null,
  pickedUp: false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: [
    hist('diterima', '2026-11-25T03:00:00.000Z'),
    hist('konfirmasi', '2026-11-26T03:00:00.000Z'),
    hist('pengerjaan', '2026-11-27T03:00:00.000Z'),
    hist('selesai', '2026-11-28T03:00:00.000Z'),
  ],
  archived: false,
  createdAt: '2026-11-25T03:00:00.000Z',
  updatedAt: '2026-11-28T03:00:00.000Z',
  deletedAt: null,
  ...over,
});

const stored = async () => (await repository.get('services', 's-budi')) as Service;

beforeEach(async () => {
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
  useSessionStore.setState({ currentEmployee: sari });
  await repository.put('services', budi());
});

afterEach(() => {
  useSessionStore.setState({ currentEmployee: null });
  resetRepository();
});

describe('Diskon servis (F-07.2, L-74)', () => {
  it('melebihi sisa tagihan: pesan di bawah kolom dan Simpan mati; Rp25.000: tersimpan dengan catatan internal', async () => {
    render(<DiscountModal open onClose={() => {}} service={budi()} />);
    const field = await screen.findByLabelText('Diskon (Rp)');
    fireEvent.change(field, { target: { value: '400000' } });
    expect(await screen.findByText(/Diskon melebihi sisa tagihan/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Simpan diskon' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(field, { target: { value: '25000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan diskon' }));
    });
    await waitFor(async () => expect((await stored()).discount).toBe(25000));
    const last = ((await stored()).history ?? []).at(-1)!;
    expect(last.internal).toBe(true);
    expect(last.note).toContain('Sari Dewi');
  });
});

describe('Serah dengan sisa tagihan (F-07.5, L-74b)', () => {
  it('tanpa alasan ditolak dan tiket tak berubah; dengan alasan: diambil, alasan tercatat internal', async () => {
    render(<HandoverModal open onClose={() => {}} service={budi()} />);
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Serahkan' }));
    });
    expect(await screen.findByText('Isi alasan serah dengan sisa tagihan.')).toBeTruthy();
    expect((await stored()).pickedUp).toBe(false);

    fireEvent.change(screen.getByLabelText('Alasan (wajib)'), { target: { value: 'Pelanggan langganan, bayar Jumat' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Serahkan' }));
    });
    await waitFor(async () => expect((await stored()).pickedUp).toBe(true));
    const last = ((await stored()).history ?? []).at(-1)!;
    expect(last.internal).toBe(true);
    expect(last.reason).toBe('Pelanggan langganan, bayar Jumat');
  });
});

describe('Mundur tahap (F-02.4, L-72b)', () => {
  it('dari Selesai ke Pengerjaan dengan alasan: garansi dan diskon terhapus, alasan tercatat', async () => {
    await repository.put('services', budi({ discount: 25000 }));
    const svc = await stored();
    render(<StepBackModal open onClose={() => {}} service={svc} history={svc.history ?? []} />);
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Mundurkan' }));
    });
    expect(await screen.findByText('Isi alasan memundurkan tahap.')).toBeTruthy();
    expect((await stored()).status).toBe('selesai');

    fireEvent.change(screen.getByLabelText('Alasan (wajib)'), { target: { value: 'Layar masih berkedip' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mundurkan' }));
    });
    await waitFor(async () => expect((await stored()).status).toBe('pengerjaan'));
    const after = await stored();
    expect(after.warrantyServiceUntil).toBeNull();
    expect(after.discount).toBe(0);
    expect(after.completedAt).toBeUndefined();
    expect((after.history ?? []).at(-1)!.reason).toBe('Layar masih berkedip');
  });
});
