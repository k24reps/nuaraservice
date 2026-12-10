import { repository } from '@/data';
import { partWarranties } from '@/lib/business/services';
import { publicTrackHistory, trackLinkActive, workshopPoint } from '@/lib/business/tracking';
import type { TrackResult } from './TrackingPage';

/**
 * Pencarian nomor untuk pratinjau lokal (`/dev/lacak`, adapter di memori), dibatasi toko dari `?org=`.
 * Dipisah dari TrackingPage dan dimuat lewat `import()` supaya repository dan adapter penyimpanan
 * tidak ikut terunduh oleh pelanggan di host lacak (L-89).
 */
export async function lookupLocalTrack(orgId: string, searchNo: string): Promise<TrackResult> {
  repository.setScope(orgId, null);
  const [org, services, outlets] = await Promise.all([
    repository.getSingleton('organization'),
    repository.list('services'),
    repository.list('outlets'),
  ]);
  const svc =
    services.find((s) => s.serviceNo.toLowerCase() === searchNo.trim().toLowerCase()) ?? null;
  const orgRec = org as
    | {
        name?: string;
        phone?: string;
        address?: string;
        logoDataUrl?: string | null;
        settings?: { publicNote?: string; privacyNotice?: string };
      }
    | null;
  // Cermin server (0114): tiket di luar masa aktif hanya meninggalkan kontak toko.
  const inactive = !!svc && !trackLinkActive(svc);
  const live = svc && !inactive ? svc : null;
  const point = live ? workshopPoint(outlets, live.outletId) : null;
  return {
    orgName: orgRec?.name ?? 'Nuara Service',
    orgPhone: orgRec?.phone ?? '',
    orgAddress: inactive ? '' : (orgRec?.address ?? ''),
    orgLogoUrl: inactive ? null : (orgRec?.logoDataUrl ?? null),
    orgNote: inactive ? '' : (orgRec?.settings?.publicNote ?? '').trim(),
    privacyNotice: inactive ? '' : (orgRec?.settings?.privacyNotice ?? '').trim(),
    orgLat: point?.lat ?? null,
    orgLng: point?.lng ?? null,
    inactive,
    service: live
      ? {
          serviceNo: live.serviceNo,
          device: live.device,
          category: live.category,
          status: live.status,
          accessories: live.accessories ?? '',
          warrantyServiceUntil: live.warrantyServiceUntil,
          warrantyPartsUntil: live.warrantyPartsUntil,
          partWarranties: partWarranties(live.spareparts ?? []),
          pickedUp: live.pickedUp,
        }
      : null,
    publicHistory: live ? publicTrackHistory(live.history ?? []) : [],
  };
}
