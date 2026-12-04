import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getServicePrintMeta, recordServicePrint } from '@/data/servicePrint';
import { useCollection } from '@/hooks/useCollection';
import { useServiceHistory } from '@/hooks/useServiceHistory';
import { trackingUrl } from '@/lib/business/notify';
import { trackOrigin } from '@/lib/trackHost';
import { isCloudMode } from '@/stores/demo';
import { isServiceReprint, serviceDocPlan } from '@/lib/business/receiptContent';
import { termsOf } from '@/lib/business/serviceTerms';
import { useSessionStore } from '@/stores/session';
import type { Service } from '@/data/types';
import { printServiceReceipt } from './printReceipt';

/**
 * Satu jalan cetak nota servis untuk semua tombolnya (bilah aksi tiket, modal
 * Notifikasi, panel selesai), plus satu alamat lacak untuk QR, salin, dan pesan
 * WhatsApp. Jejak cetak dimuat SEBELUM tombol ditekan karena `window.open`
 * harus terjadi sinkron di handler klik; menunggu RPC dulu membuat pemblokir
 * popup menolak jendelanya.
 *
 * Tanpa kode lacak (mode lokal, atau RPC kode gagal) tidak ada alamat lacak: alamat
 * nomor urut lama dihapus di L-83 (P31.2).
 */
export function useServicePrint(service: Service | null) {
  const queryClient = useQueryClient();
  const org = useSessionStore((s) => s.org);
  const { data: outlets } = useCollection('outlets', { includeArchived: true });
  const queryKey = ['service-print-meta', service?.id ?? ''];
  const { data: meta } = useQuery({
    queryKey,
    queryFn: () => (service ? getServicePrintMeta(service) : Promise.resolve(null)),
    enabled: !!service,
    // Satu baris kecil, dan perangkat lain bisa saja baru mencetak.
    staleTime: 0,
    // Sebelum 0100 RPC-nya belum ada; mengulang tiga kali hanya menunda.
    retry: false,
  });

  // S&K tiket ada di entri riwayat pertama. Riwayat cloud dimuat terpisah dari
  // daftar servis, dengan kunci kueri yang sama dengan linimasa detail tiket.
  const terms = termsOf(useServiceHistory(service));

  const trackCode = meta?.trackCode ?? null;
  // Tanpa kode tak ada link (L-83): nota tercetak tanpa QR, pesan tanpa baris tautan.
  const trackLink = service ? trackingUrl(window.location.origin, trackCode, trackOrigin()) : '';
  // Cloud: kode lacak dimuat dulu (undefined = masih memuat), supaya nota pertama tak tercetak tanpa QR.
  // Bila RPC gagal (null), cetak tetap boleh, tanpa QR.
  const metaPending = isCloudMode() && meta === undefined;

  const print = () => {
    if (!service || !org) return;
    const plan = serviceDocPlan(service);
    const opened = printServiceReceipt(service, org, outlets, {
      trackCode,
      trackOrigin: trackOrigin(),
      reprint: isServiceReprint(meta, plan),
      terms,
    });
    if (!opened) return;
    void recordServicePrint(service, plan.kind)
      .then((next) => {
        if (next) queryClient.setQueryData(queryKey, next);
      })
      .catch(() => {
        // Jejak cetak tak boleh menggagalkan cetakan yang sudah terbuka.
      });
  };

  return { trackCode, trackLink, print, canPrint: !!service && !!org && !metaPending, metaPending };
}
