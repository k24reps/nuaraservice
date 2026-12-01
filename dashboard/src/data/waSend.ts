import type { Repository } from './repository';
import type { Service } from './types';
import type { WaTemplateKey } from '@/lib/business/notify';
import { waSentEntry } from '@/lib/business/waLog';

/**
 * Mencatat satu pengiriman WhatsApp ke tiket (L-76): entri riwayat internal (jenis, staf, waktu),
 * dan untuk pesan Diterima juga `linkSentAt` (penanda "Link belum dikirim" hilang). Dipanggil SEBELUM
 * WhatsApp dibuka: bila pencatatan gagal (koneksi putus), pemanggil tidak membuka WhatsApp dan staf
 * diberi tahu "Belum tercatat". Waktu penanda ditetapkan server (0113); yang dikirim hanya sinyalnya.
 */
export async function recordWaSend(
  repo: Pick<Repository, 'get' | 'patch'>,
  service: Service,
  kind: WaTemplateKey,
  me: { id: string; name: string } | null | undefined,
  now: string = new Date().toISOString(),
): Promise<void> {
  // Riwayat harus yang terbaru: entri baru ditambahkan ke ekor, tak menimpa yang ditulis perangkat lain.
  const fresh = (await repo.get('services', service.id)) ?? service;
  await repo.patch('services', service.id, {
    history: [...(fresh.history ?? []), waSentEntry({ kind, me, now })],
    ...(kind === 'diterima' && !fresh.linkSentAt ? { linkSentAt: now } : {}),
  });
}
