import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import type { Service } from '@/data/types';
import { profitByDeviceCategory } from '@/lib/business/reports';
import { id as idDict } from '@/i18n/id';
import pageTsx from './ReportsPage.tsx?raw';
import { BrandProfitPanel } from './ReportsPage';

/**
 * L-105 (P53): kartu "Laba per Merek" di Laporan. Contoh: Desember 2026, merek Asus, Samsung, Lenovo, dan
 * tiket lama tanpa merek. Kartu bergaya sama dengan Laba per Kategori Perangkat; chip jenis perangkat
 * menyaring; sepuluh merek bernama tampil dulu, "Lihat semua (N)" membuka sisanya; "Tanpa merek" terakhir.
 */
const ORG = 'o1';
const FROM = '2026-12-01';
const TO = '2026-12-31';

const tiket = (id: string, brand: string, category: string, finalCost: number, over: Partial<Service> = {}): Service =>
  ({
    id,
    orgId: ORG,
    outletId: null,
    serviceNo: `NS-${id}`,
    customerId: 'c1',
    customerName: 'Uji',
    customerPhone: '08',
    category,
    device: 'Unit',
    brand,
    complaint: '',
    accessories: '',
    status: 'selesai',
    technicianId: null,
    technicianName: 'Andi',
    estimateCost: 0,
    finalCost,
    downPayment: 0,
    spareparts: [],
    warrantyServiceUntil: null,
    warrantyPartsUntil: null,
    pickedUp: true,
    pickedUpAt: '2026-12-10T05:00:00.000Z',
    warrantyClaimOf: null,
    history: [],
    archived: false,
    createdAt: '2026-12-01T05:00:00.000Z',
    updatedAt: '2026-12-10T05:00:00.000Z',
    deletedAt: null,
    ...over,
  }) as Service;

const wrap = (ui: React.ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);

// Chip dan jumlah unit dihitung dari kartu kategori, seperti yang dilakukan halaman Laporan.
const panel = (services: Service[]) => {
  const cats = profitByDeviceCategory(services);
  return wrap(
    <BrandProfitPanel
      from={FROM}
      to={TO}
      categories={cats.map((c): [string, number] => [c.category, c.count])}
      totalUnits={cats.reduce((t, c) => t + c.count, 0)}
    />,
  );
};
const namaBaris = () =>
  screen
    .getAllByRole('listitem')
    .map((li) => (li.querySelector('span')?.firstChild?.textContent ?? '').trim());

beforeEach(() => {
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
});
afterEach(() => {
  cleanup();
  resetRepository();
});

describe('kartu Laba per Merek', () => {
  it('urut laba terbesar, ejaan digabung, Tanpa merek terakhir walau labanya terbesar', async () => {
    const data = [
      tiket('1', 'Asus', 'Laptop', 500_000),
      tiket('2', 'Samsung', 'HP', 450_000),
      tiket('3', 'samsung', 'HP', 300_000),
      tiket('4', 'Lenovo', 'Laptop', 700_000),
      tiket('5', '', 'Printer', 2_000_000),
    ];
    await repository.putMany('services', data);
    render(panel(data));
    expect(await screen.findByText('Samsung')).toBeTruthy();
    expect(namaBaris()).toEqual(['Samsung', 'Lenovo', 'Asus', idDict['reports.tanpaMerek']]);
    expect(screen.queryByText('samsung')).toBeNull();
    const samsung = screen.getByText('Samsung').closest('li') as HTMLElement;
    expect(samsung.textContent).toContain('2 unit');
    expect(samsung.textContent).toContain('Rp 750.000');
  });

  it('sepuluh merek bernama tampil dulu; "Lihat semua (12)" membuka sisanya dan Tanpa merek tetap terakhir', async () => {
    const data = [
      ...Array.from({ length: 12 }, (_, i) => tiket(`b${i}`, `Merek${String.fromCharCode(65 + i)}`, 'HP', 900_000 - i * 50_000)),
      tiket('t', '', 'HP', 3_000_000),
    ];
    await repository.putMany('services', data);
    render(panel(data));
    await screen.findByText('MerekA');
    expect(namaBaris()).toHaveLength(11); // 10 merek + Tanpa merek
    expect(screen.queryByText('MerekK')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lihat semua (12)' }));
    expect(screen.getByText('MerekL')).toBeTruthy();
    const nama = namaBaris();
    expect(nama).toHaveLength(13);
    expect(nama[12]).toBe(idDict['reports.tanpaMerek']);
    fireEvent.click(screen.getByRole('button', { name: idDict['reports.merekTop'] }));
    expect(screen.queryByText('MerekL')).toBeNull();
  });

  it('sepuluh merek atau kurang: tanpa tombol Lihat semua', async () => {
    const data = Array.from({ length: 10 }, (_, i) => tiket(`b${i}`, `Merek${i}`, 'HP', 100_000 + i));
    await repository.putMany('services', data);
    render(panel(data));
    await screen.findByText('Merek0');
    expect(screen.queryByRole('button', { name: /Lihat semua/ })).toBeNull();
  });

  it('chip jenis perangkat menyaring daftar; kembali ke Semua mengembalikannya', async () => {
    const data = [
      tiket('1', 'Asus', 'Laptop', 500_000),
      tiket('2', 'Lenovo', 'Laptop', 700_000),
      tiket('3', 'Samsung', 'HP', 450_000),
      tiket('4', 'Canon', 'Printer', 300_000),
    ];
    await repository.putMany('services', data);
    render(panel(data));
    await screen.findByText('Samsung');
    const chips = within(screen.getByRole('group', { name: idDict['reports.merekJenisLabel'] }));
    fireEvent.click(chips.getByRole('button', { name: /^Laptop/ }));
    await screen.findByText('Lenovo');
    expect(screen.queryByText('Samsung')).toBeNull();
    expect(namaBaris()).toEqual(['Lenovo', 'Asus']);
    // Catatan "jumlah sama dengan kartu kategori" hanya berlaku untuk Semua.
    expect(screen.queryByText(idDict['reports.merekTotalNote'])).toBeNull();
    fireEvent.click(chips.getByRole('button', { name: /^Semua/ }));
    await screen.findByText('Samsung');
    expect(namaBaris()).toHaveLength(4);
    expect(screen.getByText(idDict['reports.merekTotalNote'])).toBeTruthy();
  });

  it('tanpa unit diambil di periode itu: pesan kosong yang sama dengan kartu kategori', async () => {
    render(panel([]));
    expect(await screen.findByText(idDict['reports.belumAdaServisSelesai'])).toBeTruthy();
  });

  it('kartu memakai kueri sendiri: tidak ikut reportLoad bersama dan tak ada media query', () => {
    const body = pageTsx.slice(pageTsx.indexOf('export function BrandProfitPanel'), pageTsx.indexOf('export function ZeroCostPanel'));
    expect(body).toContain('useBrandProfit(');
    expect(body).toContain('<LoadState queries={[query]} />');
    expect(body).not.toContain('reportLoad');
    expect(pageTsx).toMatch(/<BrandProfitPanel[\s\S]*?\/>/);
  });
});
