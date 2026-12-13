import { repository } from '@/data';
import {
  fetchServiceReceivables,
  fetchCategoryProfit,
  fetchBrandProfit,
  fetchServiceStageCounts,
} from '@/data/supabase-client';
import {
  agingFromRows,
  receivablesAging,
  profitByDeviceCategory,
  profitByBrand,
  cancelDate,
  completionDate,
  awaitingPickup,
  pickupDate,
  stageCounts,
  NO_STAGE_COUNTS,
  type StageCounts,
  type Receivable,
  type CategoryProfit,
  type BrandProfit,
  type PickupWait,
} from '@/lib/business/reports';
import { visibleServices } from '@/lib/business/services';
import type { Service } from '@/data/types';
import { addDays, localDayStartISO, isInRange } from '@/lib/time';
import { useSessionStore } from '@/stores/session';
import { isCloudMode } from '@/stores/demo';
import { useDerivedQuery } from './useCollection';

const NO_RECEIVABLES: Receivable[] = [];
const NO_CATEGORIES: CategoryProfit[] = [];
const NO_BRANDS: BrandProfit[] = [];
const NO_SERVICES: Service[] = [];
const NO_PICKUPS: PickupWait[] = [];
/** Batas tiket belum tuntas yang diambil untuk "menunggu diambil" (Dashboard: 60). */
const OPEN_LIMIT = 500;

/**
 * Piutang servis: keadaan SEKARANG, bukan besaran periode. Dulu dihitung dari
 * tiket yang dibuat pada periode yang sedang dilihat, sehingga tiket tiga bulan
 * lalu yang belum lunas — justru yang paling perlu ditagih — tidak pernah
 * muncul. Cloud menghitungnya dari seluruh tabel lewat RPC (0074).
 */
export function useReceivables() {
  const orgId = useSessionStore((s) => s.org?.id ?? null);
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'receivables'],
    async () => {
      if (isCloudMode() && orgId) {
        return agingFromRows(await fetchServiceReceivables({ orgId, outletId }));
      }
      return receivablesAging(await repository.list('services'));
    },
    NO_RECEIVABLES,
  );
}

/**
 * Laba per kategori perangkat menurut tanggal DIAMBIL (L-80, P18.27; tiket Dibatalkan:
 * tanggal batal), definisi periode yang sama dengan Performa Teknisi dan Beranda.
 * Sebelumnya tanggal Selesai (0074), dan sebelum itu tanggal tiket MASUK. Unit yang
 * selesai tetapi belum diambil belum masuk omzet.
 */
export function useCategoryProfit(from: string, to: string, enabled = true) {
  const orgId = useSessionStore((s) => s.org?.id ?? null);
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'categoryProfit', from, to],
    async () => {
      const start = localDayStartISO(from);
      const end = localDayStartISO(addDays(to, 1));
      if (isCloudMode() && orgId) {
        return fetchCategoryProfit({ orgId, from: start, to: end, outletId });
      }
      const services = await repository.list('services');
      // Lokal/demo: himpunan yang sama, disaring dengan aturan yang sama.
      const done = services.filter((s) => {
        const at = s.status === 'batal' ? cancelDate(s) : pickupDate(s);
        return at !== null && isInRange(at, from, to);
      });
      return profitByDeviceCategory(done);
    },
    NO_CATEGORIES,
    // Laba dan modal hanya untuk Pemilik (P31.1); server menolak peran lain (0118).
    enabled,
  );
}

/**
 * Laba per merek (L-105), himpunan tiket dan periode yang sama dengan `useCategoryProfit`.
 * `category` null = semua jenis perangkat. Kueri sendiri: galatnya tidak menutup kartu lain.
 */
export function useBrandProfit(from: string, to: string, category: string | null, enabled = true) {
  const orgId = useSessionStore((s) => s.org?.id ?? null);
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'brandProfit', from, to, category],
    async () => {
      const start = localDayStartISO(from);
      const end = localDayStartISO(addDays(to, 1));
      if (isCloudMode() && orgId) {
        return fetchBrandProfit({ orgId, from: start, to: end, outletId, category });
      }
      const services = await repository.list('services');
      const done = services.filter((s) => {
        const at = s.status === 'batal' ? cancelDate(s) : pickupDate(s);
        return at !== null && isInRange(at, from, to);
      });
      return profitByBrand(done, category);
    },
    NO_BRANDS,
    // Laba hanya untuk Pemilik; server menolak peran lain (0125).
    enabled,
  );
}

/**
 * Tiket yang SELESAI dalam periode (tanggal lokal `completedAt`, atau riwayat
 * di adapter lokal) — himpunan yang sama dengan Laba per Kategori. Dipakai
 * kartu Mutu Servis dan Performa Teknisi, yang butuh part tiap tiket untuk
 * menghitung laba. Cloud memfilter di server lewat kolom `completed_at`
 * (0080), jadi tidak terpotong batas 1000 baris daftar servis.
 */
export function useCompletedServices(from: string, to: string) {
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'completedRange', from, to],
    async () => {
      const inRange = (s: Service) => {
        const at = completionDate(s);
        return at !== null && isInRange(at, from, to);
      };
      if (isCloudMode()) {
        const rows = await repository.listByDateRange(
          'services',
          'completedAt',
          localDayStartISO(from),
          localDayStartISO(addDays(to, 1)),
        );
        return rows.filter(inRange);
      }
      // Lokal/demo: baris lama tak membawa completedAt; completionDate membaca riwayat.
      return (await repository.list('services')).filter(inRange);
    },
    NO_SERVICES,
  );
}

/**
 * Tiket yang DIAMBIL dalam periode (selesai atau lunas; tanggal lokal `pickedUpAt`,
 * selain itu entri riwayat atau `updatedAt`): himpunan yang sama dengan Laba per
 * Kategori. Dipakai Performa Teknisi (L-80, P18.39), yang butuh part tiap tiket
 * untuk menghitung laba. Cloud memfilter di server lewat kolom `picked_up_at`.
 */
export function usePickedUpServices(from: string, to: string) {
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'pickedUpRange', from, to],
    async () => {
      const inRange = (s: Service) => {
        const at = pickupDate(s);
        return s.status !== 'batal' && at !== null && isInRange(at, from, to);
      };
      if (isCloudMode()) {
        const rows = await repository.listByDateRange(
          'services',
          'pickedUpAt',
          localDayStartISO(from),
          localDayStartISO(addDays(to, 1)),
        );
        return rows.filter(inRange);
      }
      return (await repository.list('services')).filter(inRange);
    },
    NO_SERVICES,
  );
}

/**
 * Tiket per tahap (masuk, selesai, diambil, dibatalkan, dikembalikan), tiap tahap menurut
 * tanggalnya sendiri di dalam periode (L-80, P18.39). Cloud menghitung di server (0116, dari
 * seluruh tiket); lokal/demo memakai cermin murninya.
 */
export function useStageCounts(from: string, to: string, enabled = true) {
  const orgId = useSessionStore((s) => s.org?.id ?? null);
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery<StageCounts>(
    ['collection', 'services', outletId, 'stageCounts', from, to],
    async () => {
      if (isCloudMode() && orgId) {
        return fetchServiceStageCounts({
          orgId,
          from: localDayStartISO(from),
          to: localDayStartISO(addDays(to, 1)),
          outletId,
        });
      }
      return stageCounts(await repository.list('services'), from, to);
    },
    NO_STAGE_COUNTS,
    enabled,
  );
}

/**
 * Unit yang sudah selesai atau batal tapi belum diambil: keadaan SEKARANG,
 * berapa pun umur tiketnya — seperti piutang, yang paling tua justru yang
 * paling perlu dihubungi. Cloud memakai kueri tiket belum tuntas yang sama
 * dengan Dashboard (`openOnly`), bukan daftar 1000 tiket terbaru.
 */
export function useAwaitingPickup() {
  const outletId = useSessionStore((s) => s.activeOutletId);

  return useDerivedQuery(
    ['collection', 'services', outletId, 'awaitingPickup'],
    async () => {
      const rows = repository.queryServices
        ? await repository.queryServices({ openOnly: true, visibleOnly: true, limit: OPEN_LIMIT })
        : visibleServices(await repository.list('services'));
      return awaitingPickup(rows);
    },
    NO_PICKUPS,
  );
}

