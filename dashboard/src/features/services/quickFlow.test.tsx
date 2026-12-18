import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { InMemoryAdapter } from '@/data/in-memory-adapter';
import { installRepository, repository, resetRepository } from '@/data';
import type { Employee, InventoryItem, Service } from '@/data/types';
import { useSessionStore } from '@/stores/session';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';
import detailRaw from './ServiceDetailPage.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import statusModalRaw from './StatusModal.tsx?raw';
import quickRaw from './quickStatus.ts?raw';
import { StatusModal } from './StatusModal';
import { EstimatePopover } from './EstimatePopover';
import cssRaw from '@/styles/app.css?raw';
import { StaleTicketError, moveStage, recordRejection } from './quickStatus';

/**
 * L-108 (P56, PRD F-03.8): perpindahan tahap satu ketukan. Contoh: NS-0412, Asus VivoBook milik Bu Rina,
 * estimasi Rp 450.000; Dewi (Admin) dan Rizal (Teknisi) yang menekan. Yang diperiksa isi tiket di repository,
 * sama seperti hasil dialog Ubah Status. Penegakan di server tak berubah (0107, uji-0107).
 */
const toastMock = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@/stores/toast', () => ({ toast: toastMock }));

const ORG = 'o1';
const dewi = { id: 'e-dewi', name: 'Dewi', role: 'admin' } as unknown as Employee;
const rizal = { id: 'e-rizal', name: 'Rizal', role: 'karyawan' } as unknown as Employee;

const lf = (s: string) => s.replace(/\r\n/g, '\n');
const detail = lf(detailRaw);
const list = lf(listRaw);
const statusModal = lf(statusModalRaw);
const quick = lf(quickRaw);
const css = lf(cssRaw);

const ticket = (over: Partial<Service> = {}): Service => ({
  id: 's-rina',
  orgId: ORG,
  outletId: null,
  serviceNo: 'NS-0412',
  customerId: '',
  customerName: 'Bu Rina',
  customerPhone: '',
  category: 'Laptop',
  device: 'Asus VivoBook',
  complaint: 'Mati total',
  accessories: '',
  status: 'diagnosa',
  technicianId: 'e-rizal',
  technicianName: 'Rizal',
  estimateCost: 450_000,
  finalCost: 0,
  downPayment: 0,
  spareparts: [],
  warrantyServiceUntil: null,
  warrantyPartsUntil: null,
  pickedUp: false,
  pickedUpAt: null,
  warrantyClaimOf: null,
  history: [{ at: '2026-12-17T03:00:00.000Z', status: 'diterima', by: '', byName: 'Dewi', note: 'Diterima', internal: false }],
  archived: false,
  createdAt: '2026-12-17T03:00:00.000Z',
  updatedAt: '2026-12-17T03:00:00.000Z',
  deletedAt: null,
  ...over,
});

const lcd: InventoryItem = {
  id: 'i-lcd',
  orgId: ORG,
  outletId: null,
  name: 'LCD 14 inci',
  category: 'Sparepart',
  sku: 'LCD14',
  stock: 3,
  minStock: 1,
  costPrice: 300_000,
  sellPrice: 400_000,
  supplierId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

const stored = async () => (await repository.get('services', 's-rina')) as Service;
const wrap = (ui: ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

beforeEach(async () => {
  vi.clearAllMocks();
  installRepository(new InMemoryAdapter());
  repository.setScope(ORG, null);
  useSessionStore.setState({ currentEmployee: dewi });
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({ currentEmployee: null });
  resetRepository();
});

describe('moveStage: perpindahan tahap tanpa dialog', () => {
  it('Diterima ke Diagnosa: tahap berubah, riwayat tahap ditulis atas nama staf, biaya tak disentuh', async () => {
    await repository.put('services', ticket({ status: 'diterima' }));
    await moveStage(ticket({ status: 'diterima' }), 'diagnosa', { actor: { id: dewi.id, name: dewi.name } });
    const s = await stored();
    expect(s.status).toBe('diagnosa');
    expect(s.finalCost).toBe(0);
    expect(s.estimateCost).toBe(450_000);
    expect(s.history?.at(-1)).toMatchObject({ status: 'diagnosa', by: 'e-dewi', byName: 'Dewi', note: 'Diagnosa', internal: false });
    expect(s.history).toHaveLength(2);
  });

  it('Ajukan estimasi dengan estimasi tiket: biaya yang diajukan = estimasi, estimasi tiket tetap', async () => {
    await repository.put('services', ticket());
    await moveStage(ticket(), 'konfirmasi', { actor: { id: dewi.id, name: dewi.name }, cost: 450_000 });
    const s = await stored();
    expect(s).toMatchObject({ status: 'konfirmasi', finalCost: 450_000, estimateCost: 450_000 });
  });

  it('Ajukan estimasi dari kotak kecil: estimasi tiket yang kosong ikut terisi, supaya pesan WA memuat harga', async () => {
    await repository.put('services', ticket({ estimateCost: 0 }));
    await moveStage(ticket({ estimateCost: 0 }), 'konfirmasi', { actor: { id: dewi.id, name: dewi.name }, cost: 520_000 });
    expect(await stored()).toMatchObject({ status: 'konfirmasi', finalCost: 520_000, estimateCost: 520_000 });
  });

  it('Pelanggan setuju: keputusan Disetujui dengan nama dan waktu, catatan internal sebelum entri tahap', async () => {
    const svc = ticket({ status: 'konfirmasi', finalCost: 450_000 });
    await repository.put('services', svc);
    await moveStage(svc, 'pengerjaan', {
      actor: { id: dewi.id, name: dewi.name },
      approvedNote: idDict['estimateDecision.historyApproved'],
    });
    const s = await stored();
    expect(s).toMatchObject({ status: 'pengerjaan', estimateDecision: 'disetujui', estimateDecidedByName: 'Dewi', estimateDecidedBy: 'e-dewi' });
    expect(s.estimateDecidedAt).toBeTruthy();
    const tail = s.history!.slice(-2);
    expect(tail[0]).toMatchObject({ status: 'edit', note: 'Estimasi disetujui pelanggan', internal: true, byName: 'Dewi' });
    expect(tail[1]).toMatchObject({ status: 'pengerjaan', internal: false });
  });

  it('sudah Disetujui lalu Menunggu part: tidak menulis keputusan atau catatan persetujuan lagi', async () => {
    const svc = ticket({ status: 'konfirmasi', estimateDecision: 'disetujui', estimateDecidedByName: 'Sari' });
    await repository.put('services', svc);
    await moveStage(svc, 'tunggu', { actor: { id: dewi.id, name: dewi.name } });
    const s = await stored();
    expect(s).toMatchObject({ status: 'tunggu', estimateDecision: 'disetujui', estimateDecidedByName: 'Sari' });
    expect(s.history!.filter((h) => h.internal)).toHaveLength(0);
  });

  it('masuk Pengerjaan memotong stok part yang belum dipotong, seperti dialog', async () => {
    await repository.put('inventory', lcd);
    const part = { itemId: 'i-lcd', name: 'LCD 14 inci', qty: 1, costPrice: 300_000, sellPrice: 400_000, deducted: false };
    const svc = ticket({ status: 'tunggu', estimateDecision: 'disetujui', spareparts: [part] });
    await repository.put('services', svc);
    await moveStage(svc, 'pengerjaan', { actor: { id: dewi.id, name: dewi.name } });
    expect((await repository.get('inventory', 'i-lcd'))!.stock).toBe(2);
    const s = await stored();
    expect(s.status).toBe('pengerjaan');
    expect(s.spareparts[0].deducted).toBe(true);
  });

  it('tiket yang berubah di perangkat lain ditolak dan tak ada yang ditulis', async () => {
    const loaded = ticket({ status: 'konfirmasi' });
    await repository.put('services', { ...loaded, status: 'pengerjaan', estimateDecision: 'disetujui' });
    await expect(
      moveStage(loaded, 'pengerjaan', { actor: { id: dewi.id, name: dewi.name }, approvedNote: 'x' }),
    ).rejects.toBeInstanceOf(StaleTicketError);
    const s = await stored();
    expect(s.history).toHaveLength(1);
    expect(s.estimateDecidedByName ?? '').toBe('');
  });
});

describe('recordRejection: Pelanggan menolak oleh Teknisi', () => {
  it('mencatat Ditolak dengan nama dan waktu, tahap tetap di Konfirmasi biaya', async () => {
    const svc = ticket({ status: 'konfirmasi', finalCost: 450_000 });
    await repository.put('services', svc);
    await recordRejection(svc, { id: rizal.id, name: rizal.name }, idDict['estimateDecision.historyRejected']);
    const s = await stored();
    expect(s).toMatchObject({ status: 'konfirmasi', estimateDecision: 'ditolak', estimateDecidedByName: 'Rizal' });
    expect(s.history?.at(-1)).toMatchObject({ status: 'edit', note: 'Estimasi ditolak pelanggan', internal: true });
  });

  it('tiket yang sudah pindah dari Konfirmasi biaya ditolak', async () => {
    const svc = ticket({ status: 'pengerjaan', estimateDecision: 'disetujui' });
    await repository.put('services', svc);
    await expect(recordRejection(svc, { id: rizal.id, name: rizal.name }, 'x')).rejects.toBeInstanceOf(StaleTicketError);
    expect((await stored()).estimateDecision).toBe('disetujui');
  });
});

describe('dialog Ubah Status (L-108)', () => {
  const open = (svc: Service, extra: { initialTarget?: Service['status'] } = {}) =>
    render(wrap(<StatusModal open onClose={() => {}} service={svc} onSaved={() => {}} {...extra} />));

  it('Selesai dengan garansi 0: peringatan di dalam dialog, tombol "Simpan tanpa garansi", tanpa popup kedua', async () => {
    const svc = ticket({ status: 'pengerjaan', estimateDecision: 'disetujui', finalCost: 450_000 });
    await repository.put('services', svc);
    open(svc);
    await act(async () => {
      fireEvent.click(await screen.findByRole('radio', { name: 'Selesai' }));
    });
    fireEvent.change(screen.getByLabelText('Penanganan (wajib)'), { target: { value: 'Ganti LCD, sudah dites' } });
    fireEvent.change(screen.getByLabelText('Garansi Jasa (hari)'), { target: { value: '0' } });

    expect(await screen.findByText(idDict['serviceStatus.noWarrantyMsg'])).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Terapkan' })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan tanpa garansi' }));
    });
    expect(screen.queryByText('Selesai tanpa garansi?')).toBeNull();
    await waitFor(async () => expect((await stored()).status).toBe('selesai'));
    expect((await stored()).warrantyServiceUntil).toBeNull();
  });

  it('Selesai dengan garansi terisi: tanpa peringatan dan tombolnya tetap "Terapkan"', async () => {
    const svc = ticket({ status: 'pengerjaan', estimateDecision: 'disetujui', finalCost: 450_000 });
    await repository.put('services', svc);
    open(svc);
    await act(async () => {
      fireEvent.click(await screen.findByRole('radio', { name: 'Selesai' }));
    });
    fireEvent.change(screen.getByLabelText('Garansi Jasa (hari)'), { target: { value: '30' } });
    expect(screen.queryByText(idDict['serviceStatus.noWarrantyMsg'])).toBeNull();
    expect(screen.getByRole('button', { name: 'Terapkan' })).toBeTruthy();
  });

  it('initialTarget Batal (Pelanggan menolak oleh Admin): Batal terpilih dan alasan terisi "Estimasi ditolak pelanggan"', async () => {
    const svc = ticket({ status: 'konfirmasi', finalCost: 450_000 });
    await repository.put('services', svc);
    open(svc, { initialTarget: 'batal' });
    const radio = await screen.findByRole('radio', { name: 'Dibatalkan' });
    await waitFor(() => expect(radio.getAttribute('aria-checked')).toBe('true'));
    expect((screen.getByLabelText('Catatan (wajib)') as HTMLInputElement).value).toBe('Estimasi ditolak pelanggan');
  });

  it('initialTarget yang tak boleh bagi perannya diabaikan (Teknisi tak membatalkan)', async () => {
    useSessionStore.setState({ currentEmployee: rizal });
    const svc = ticket({ status: 'konfirmasi', finalCost: 450_000 });
    await repository.put('services', svc);
    open(svc, { initialTarget: 'batal' });
    await screen.findByRole('radio', { name: 'Pengerjaan' });
    expect(screen.queryByRole('radio', { name: 'Dibatalkan' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Pengerjaan' }).getAttribute('aria-checked')).toBe('false');
  });
});

describe('kabel: tombol di detail tiket, daftar tak berubah (PRD F-03.8)', () => {
  it('detail tiket memakai quickActions untuk yang boleh mengerjakan tiket dan menaruhnya sebelum "Ubah Status"', () => {
    expect(detail).toContain('const quick = canWork ? quickActions(service, role) : [];');
    expect(detail.indexOf('...quick.map(')).toBeGreaterThan(0);
    expect(detail.indexOf('...quick.map(')).toBeLessThan(detail.indexOf("key: 'status', icon: ArrowRight"));
    expect(detail).toContain('primary: !canHandover && quick.length === 0');
  });

  it('hanya tombol pertama yang utama; estimasi kosong membuka kotak kecil, bukan dialog', () => {
    expect(detail).toContain('primary: i === 0');
    expect(detail).toContain('<EstimatePopover busy={quickBusy}');
    expect(detail).toContain("a.key === 'submitEstimate' && service.estimateCost <= 0");
  });

  it('Pelanggan menolak bagi Admin/Pemilik membuka dialog Batal, bukan menyimpan sendiri', () => {
    expect(detail).toContain("if (a.target === 'batal') return openStatus(false, 'batal');");
    expect(detail).toContain('initialTarget={statusTarget}');
  });

  it('tawaran WA lewat aturan yang sama dengan dialog dan hanya bagi yang melihat nomor', () => {
    expect(detail).toContain('const offer = canSeeCustomerPhone(role)');
    expect(detail).toContain('waOfferAfterStatus({ target: a.target, isExpress: !!service.isExpress, handedOver: false })');
  });

  it('daftar Servis tidak mendapat tombol baru: lencana status tetap membuka dialog', () => {
    expect(list).not.toContain('quickActions');
    expect(list).not.toContain('serviceQuick.');
    expect(list).toContain('<StatusModal');
  });

  it('dialog Ubah Status tak lagi memakai popup "Selesai tanpa garansi?"', () => {
    expect(statusModal).not.toContain('confirmNoWarranty');
    expect(statusModal).not.toContain('noWarrantyOk');
    expect(idDict).not.toHaveProperty('serviceStatus.noWarrantyTitle');
  });

  it('fungsi simpan: tahap Selesai, Lunas, dan Batal tak lewat quickStatus (uang dan garansi tetap di dialog)', () => {
    expect(quick).not.toContain('settleService');
    expect(quick).not.toContain('cancelService');
    expect(quick).toContain('computeStockDeduction(service.spareparts, target)');
    expect(quick).toContain("estimateDecision: 'disetujui',");
  });
});

describe('kotak kecil estimasi (tiket yang estimasinya kosong)', () => {
  const setup = (busy = false) => {
    const onSubmit = vi.fn();
    render(
      <EstimatePopover busy={busy} onSubmit={onSubmit}>
        <button type="button">Ajukan estimasi</button>
      </EstimatePopover>,
    );
    return onSubmit;
  };
  const openBox = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ajukan estimasi' }));
    });
    return screen.findByLabelText('Estimasi (Rp)');
  };

  it('angka diisi di tempat: Ajukan mengirim jumlahnya dan menutup kotak', async () => {
    const onSubmit = setup();
    fireEvent.change(await openBox(), { target: { value: '450000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ajukan' }));
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(450_000);
    await waitFor(() => expect(screen.queryByLabelText('Estimasi (Rp)')).toBeNull());
  });

  it('angka kosong atau 0 ditolak dengan peringatan, kotak tetap terbuka', async () => {
    const onSubmit = setup();
    const input = await openBox();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ajukan' }));
    });
    fireEvent.change(input, { target: { value: '0' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ajukan' }));
    });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledTimes(2);
    expect(toastMock.warning).toHaveBeenCalledWith(idDict['serviceQuick.estimateRequired']);
    expect(screen.queryByLabelText('Estimasi (Rp)')).not.toBeNull();
  });

  it('sedang menyimpan: tombol Ajukan mati supaya tak terkirim dua kali', async () => {
    const onSubmit = setup(true);
    fireEvent.change(await openBox(), { target: { value: '450000' } });
    const submit = screen.getByRole('button', { name: 'Ajukan' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('dibuka lagi: isian kosong, bukan angka sisa pembukaan sebelumnya', async () => {
    setup();
    fireEvent.change(await openBox(), { target: { value: '450000' } });
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByLabelText('Estimasi (Rp)')).toBeNull());
    expect(((await openBox()) as HTMLInputElement).value).toBe('');
  });
});

describe('susunan bilah aksi dan toast (L-108)', () => {
  it('tombol keputusan ke-2 dan ke-3 bertahan di bilah lebar dan ikut "Lainnya" hanya di bilah sempit', () => {
    expect(detail).toContain('extra: i > 0');
    expect(detail).toContain("a.extra ? '@max-[48rem]/bar:hidden' : barFold.hide");
    expect(detail).toContain('const foldCount = secondaryActions.filter((a) => !a.extra).length;');
  });

  it('di ponsel tombol satu ketukan pindah ke baris sendiri dan labelnya boleh dua baris', () => {
    expect(detail).toContain("quick.length > 0 && '@max-[30rem]/bar:flex-wrap @max-[30rem]/bar:gap-y-2'");
    expect(detail).toContain("quick.length > 0 && '@max-[30rem]/bar:basis-full'");
    expect(detail).toContain("a.key.startsWith('quick-') && '@max-[30rem]/bar:min-w-0 @max-[30rem]/bar:flex-1 @max-[30rem]/bar:rounded-2xl'");
  });

  it('toast diangkat di atas bilah aksi hanya di halaman detail tiket (kait data-ticket-page)', () => {
    expect(detail).toContain('<div data-nu data-ticket-page ');
    expect(css).toContain("html:has([data-ticket-page]) [data-sonner-toaster][data-y-position='bottom']");
    expect(css).toMatch(/data-ticket-page[^}]*--offset-bottom: 9rem !important/);
  });
});

describe('kamus tombol satu ketukan', () => {
  const keys = Object.keys(idDict).filter((k) => k.startsWith('serviceQuick.'));

  it('12 kunci Indonesia dan Inggris sama', () => {
    expect(keys).toHaveLength(12);
    expect(Object.keys(enDict).filter((k) => k.startsWith('serviceQuick.')).sort()).toEqual([...keys].sort());
    expect(idDict).toHaveProperty('serviceStatus.applyNoWarranty');
    expect(enDict).toHaveProperty('serviceStatus.applyNoWarranty');
  });

  it('nama tombol persis seperti yang disetujui Pemilik (P56.3)', () => {
    expect(idDict['serviceQuick.approveWork']).toBe('Pelanggan setuju, mulai dikerjakan');
    expect(idDict['serviceQuick.approveWait']).toBe('Pelanggan setuju, tunggu part');
    expect(idDict['serviceQuick.reject']).toBe('Pelanggan menolak');
    expect(idDict['serviceQuick.startDiagnosis']).toBe('Mulai diagnosa');
    expect(idDict['serviceQuick.waitParts']).toBe('Menunggu part');
    expect(idDict['serviceQuick.resume']).toBe('Lanjut dikerjakan');
  });
});
