import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Service } from '@/data/types';
import { id as idDict } from '@/i18n/id';
import pageTsx from './ReportsPage.tsx?raw';
import { DamagePanel } from './ReportsPage';

/**
 * L-107 (P55): kartu "Kerusakan terbanyak" di Laporan. Contoh: Desember 2026, LCD pecah paling sering
 * (5 tiket, 3 selesai), Baterai sekali, satu tiket tanpa jenis, satu klaim garansi di luar hitungan.
 * Chip jenis perangkat menyaring; sepuluh jenis tampil dulu, "Lihat semua (N)" membuka sisanya.
 */
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T05:00:00.000Z`;
const tiket = (id: string, damageTypes: string[], over: Partial<Service> = {}): Service =>
  ({
    id,
    orgId: 'o1',
    outletId: null,
    serviceNo: `NS-${id}`,
    customerId: 'c1',
    customerName: 'Uji',
    customerPhone: '08',
    category: 'HP',
    device: 'Unit',
    damageTypes,
    complaint: '',
    accessories: '',
    status: 'selesai',
    technicianId: null,
    technicianName: 'Andi',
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
    createdAt: at(1),
    updatedAt: at(1),
    deletedAt: null,
    ...over,
  }) as Service;

const contoh: Service[] = [
  tiket('a', ['LCD pecah'], { finalCost: 500000, completedAt: at(3) }),
  tiket('b', ['LCD pecah'], { status: 'lunas', finalCost: 460000, createdAt: at(2), completedAt: at(6) }),
  tiket('c', ['LCD pecah'], { status: 'batal' }),
  tiket('d', ['LCD pecah'], { status: 'pengerjaan' }),
  tiket('e', ['LCD pecah', 'Baterai'], { finalCost: 100000, createdAt: at(5), completedAt: at(6) }),
  tiket('f', [], { finalCost: 90000 }),
  tiket('g', ['LCD pecah'], { warrantyClaimOf: 'a', finalCost: 777000 }),
  tiket('h', ['Keyboard'], { category: 'Laptop', finalCost: 300000, completedAt: at(4) }),
];

afterEach(cleanup);
const baris = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('kartu Kerusakan terbanyak', () => {
  it('peringkat, rata-rata, median, dan keterangan terisi cocok dengan hitungan tangan', () => {
    render(<DamagePanel services={contoh} />);
    expect(screen.getByText(idDict['reports.kerusakanJudul'])).toBeTruthy();
    expect(screen.getByText(idDict['reports.kerusakanTag'])).toBeTruthy();
    expect(baris()).toEqual([
      'LCD pecah · rata-rata Rp 353.333 · median 2 hari · dari 3 selesai5 tiket',
      'Baterai · rata-rata Rp 100.000 · median 1 hari · dari 1 selesai1 tiket',
      'Keyboard · rata-rata Rp 300.000 · median 3 hari · dari 1 selesai1 tiket',
    ]);
    // 7 tiket bukan klaim (a sampai f dan h); f tanpa jenis.
    expect(screen.getByText(/Terisi 6 dari 7 tiket\./)).toBeTruthy();
    expect(screen.getByText(new RegExp(idDict['reports.kerusakanCatatan']))).toBeTruthy();
  });

  it('chip jenis perangkat menyaring baris dan keterangan; chip Semua mengembalikan', () => {
    render(<DamagePanel services={contoh} />);
    fireEvent.click(screen.getByRole('button', { name: /^Laptop/ }));
    expect(baris()).toEqual(['Keyboard · rata-rata Rp 300.000 · median 3 hari · dari 1 selesai1 tiket']);
    expect(screen.getByText(/Terisi 1 dari 1 tiket\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${idDict['common.all']}`) }));
    expect(baris()).toHaveLength(3);
  });

  it('jenis yang belum punya tiket selesai menulis "belum ada yang selesai", bukan Rp 0', () => {
    render(<DamagePanel services={[tiket('a', ['Mati total'], { status: 'pengerjaan' })]} />);
    expect(baris()).toEqual(['Mati total · belum ada yang selesai1 tiket']);
  });

  it('kosong menampilkan pesannya; ada tiket tanpa jenis tetap menyebut keterangan terisi', () => {
    const { unmount } = render(<DamagePanel services={[]} />);
    expect(screen.getByText(idDict['reports.kerusakanKosong'])).toBeTruthy();
    expect(screen.queryByText(/Terisi/)).toBeNull();
    unmount();
    render(<DamagePanel services={[tiket('a', [])]} />);
    expect(screen.getByText(idDict['reports.kerusakanKosong'])).toBeTruthy();
    expect(screen.getByText('Terisi 0 dari 1 tiket.')).toBeTruthy();
  });

  it('sebelas jenis: sepuluh tampil dan "Lihat semua (11)" membuka sisanya', () => {
    const banyak = Array.from({ length: 11 }, (_, i) => tiket(`t${i}`, [`Jenis ${String(i).padStart(2, '0')}`]));
    render(<DamagePanel services={banyak} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Lihat semua (11)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(11);
    fireEvent.click(screen.getByRole('button', { name: idDict['reports.kerusakanTop'] }));
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
  });

  it('sepuluh jenis atau kurang: tanpa tombol Lihat semua', () => {
    render(<DamagePanel services={contoh} />);
    expect(screen.queryByRole('button', { name: /Lihat semua/ })).toBeNull();
  });

  it('terpasang di tab Servis di bawah Laba per Merek, memakai tiket masuk periode, tanpa media query', () => {
    expect(pageTsx).toMatch(/<DamagePanel services=\{fServices\} \/>/);
    // Menunggu semua kueri: hitungan separuh jalan menyesatkan, jadi kartu memuat dulu.
    expect(pageTsx).toMatch(
      /\{reportPending \? \(\s*<Panel>\s*<PanelHead icon=\{<Wrench aria-hidden \/>\} title=\{t\('reports\.kerusakanJudul'\)\} \/>\s*<LoadState queries=\{reportLoad\} \/>\s*<\/Panel>\s*\) : \(\s*<DamagePanel services=\{fServices\} \/>/,
    );
    expect(pageTsx.indexOf('<DamagePanel services')).toBeGreaterThan(pageTsx.indexOf('<BrandProfitPanel'));
    expect(pageTsx.indexOf('<DamagePanel services')).toBeLessThan(pageTsx.indexOf('Tahapan servis.'));
    const body = pageTsx.slice(pageTsx.indexOf('export function DamagePanel'), pageTsx.indexOf('export function ZeroCostPanel'));
    expect(body).not.toMatch(/@media|max-\w+:/);
    expect(body).not.toMatch(/useCollection|useQuery|repository/);
  });
});
