/** Pembaca berkas Backup untuk alat data lama (L-104); bentuknya `BackupFile` di src/lib/business/backup.ts. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const BACKUP_APP = 'fixmaster';
/** Awal catatan riwayat alasan Rp 0, huruf kecil; samakan dengan `like 'biaya final rp 0:%'` di sql.mjs. */
export const AWALAN_RP0 = 'biaya final rp 0:';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validasi bentuk dan kembalikan data yang sama; galat berbahasa Indonesia, tanpa isi berkas. */
export function periksaBackup(data) {
  if (typeof data !== 'object' || data === null) throw new Error('Struktur berkas Backup tidak dikenali.');
  if (data.app !== BACKUP_APP) throw new Error('Berkas ini bukan Backup Nuara Dashboard.');
  if (typeof data.version !== 'number') throw new Error('Versi Backup tidak terbaca.');
  const koleksi = data.collections;
  if (typeof koleksi !== 'object' || koleksi === null) throw new Error('Backup tidak memuat data koleksi.');
  for (const [nama, baris] of Object.entries(koleksi)) {
    if (!Array.isArray(baris)) throw new Error(`Koleksi "${nama}" rusak: isinya bukan daftar data.`);
  }
  if (!Array.isArray(koleksi.services) || koleksi.services.length === 0) {
    throw new Error('Backup tidak memuat tiket servis. Unduh ulang dari aplikasi.');
  }
  return data;
}

/** Baca berkas dari disk: `{ data, sidikJari }`, sidik jari = SHA-256 isi berkas (dicatat di kepala SQL). */
export function bacaBackup(jalur) {
  let mentah;
  try {
    mentah = readFileSync(jalur);
  } catch {
    throw new Error(`Berkas Backup tidak bisa dibuka: ${jalur}`);
  }
  let data;
  try {
    data = JSON.parse(mentah.toString('utf8'));
  } catch {
    throw new Error('Berkas Backup bukan JSON yang valid.');
  }
  return { data: periksaBackup(data), sidikJari: createHash('sha256').update(mentah).digest('hex') };
}

/** Tiket dan barang yang belum dihapus-lunak. */
export const aktif = (daftar) => (Array.isArray(daftar) ? daftar : []).filter((r) => r && !r.deletedAt);

/** Pengaturan organisasi yang dibaca alat: daftar keluhan per jenis perangkat dan daftar umum. */
export function pengaturan(data) {
  const set = data.organization?.settings;
  return {
    keluhanPerKategori: set && typeof set.complaintTemplatesByCategory === 'object' ? set.complaintTemplatesByCategory : undefined,
    keluhanUmum: set?.complaintTemplates,
  };
}
