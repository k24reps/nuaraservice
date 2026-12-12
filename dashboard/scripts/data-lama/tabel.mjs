/**
 * Pembaca ekspor tabel baca-saja untuk alat data lama (L-104). Folder berisi JSON hasil `ekspor-baca.sql`:
 * services.json, inventory_items.json, organizations.json, dan meta.json (opsional). Hasilnya objek berbentuk
 * Backup, jadi usulan.mjs dan sql.mjs tidak perlu tahu dari mana datanya.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AWALAN_RP0, BACKUP_APP, periksaBackup } from './backup.mjs';

export const BERKAS_TABEL = { services: 'services.json', inventory: 'inventory_items.json', organisasi: 'organizations.json' };
const BERKAS_META = 'meta.json';

/** Satu-satunya kolom yang ikut dibaca (camelCase); kolom lain, termasuk data pribadi pelanggan, dibuang. */
export const DIBACA_TIKET = new Set([
  'id', 'serviceNo', 'createdAt', 'deletedAt', 'category', 'device', 'complaint', 'brand', 'damageTypes',
  'status', 'finalCost', 'warrantyClaimOf', 'spareparts', 'history',
]);
export const DIBACA_BARANG = new Set(['id', 'name', 'category', 'sku', 'stock', 'minStock', 'costPrice', 'sellPrice', 'deletedAt']);
const KOLOM_JSON = new Set(['damageTypes', 'spareparts', 'history']);

const camel = (k) => k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());

function bacaJson(folder, nama) {
  let mentah;
  try {
    mentah = readFileSync(join(folder, nama));
  } catch {
    throw new Error(`${nama} tidak ada di ${folder}. Jalankan ekspor-baca.sql dulu.`);
  }
  try {
    return { nilai: JSON.parse(mentah.toString('utf8')), mentah };
  } catch {
    throw new Error(`${nama} bukan JSON yang valid.`);
  }
}

/** Kolom jsonb yang diekspor sebagai teks tetap terbaca; selain itu dibiarkan. */
function bukaJson(nilai, nama, kolom) {
  if (typeof nilai !== 'string') return nilai;
  try {
    return JSON.parse(nilai);
  } catch {
    throw new Error(`${nama}: kolom ${kolom} bukan JSON yang valid.`);
  }
}

/** Dari riwayat hanya catatan alasan Rp 0 yang diperlukan alat; sisanya (nama staf, catatan lain) tidak dibawa. */
function ringkasRiwayat(riwayat) {
  if (!Array.isArray(riwayat)) return [];
  return riwayat
    .filter((h) => typeof h?.note === 'string' && h.note.trim().toLowerCase().startsWith(AWALAN_RP0))
    .map((h) => ({ note: h.note }));
}

function saring(baris, nama, diizinkan, buang) {
  if (!Array.isArray(baris)) throw new Error(`${nama} harus berisi daftar baris.`);
  return baris.map((b, i) => {
    if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new Error(`${nama} baris ${i + 1} bukan objek.`);
    const keluar = {};
    for (const [kunci, nilai] of Object.entries(b)) {
      const k = camel(kunci);
      if (!diizinkan.has(k)) {
        buang.add(kunci);
        continue;
      }
      keluar[k] = KOLOM_JSON.has(k) ? bukaJson(nilai, nama, kunci) : nilai;
    }
    if ('history' in keluar) keluar.history = ringkasRiwayat(keluar.history);
    return keluar;
  });
}

/** `organizations.json`: daftar atau satu objek yang memuat `settings`; `settings` boleh kosong (null). */
function ambilPengaturan(nilai) {
  const baris = Array.isArray(nilai) ? nilai[0] : nilai;
  if (typeof baris !== 'object' || baris === null || !('settings' in baris)) {
    throw new Error(`${BERKAS_TABEL.organisasi} harus memuat kolom settings dari tabel organizations.`);
  }
  return baris.settings ?? {};
}

/** Baca folder ekspor: `{ data, sidikJari }`; sidik jari = SHA-256 isi ketiga berkas, urutan tetap. */
export function bacaTabel(folder) {
  const tiket = bacaJson(folder, BERKAS_TABEL.services);
  const barang = bacaJson(folder, BERKAS_TABEL.inventory);
  const organisasi = bacaJson(folder, BERKAS_TABEL.organisasi);
  let meta = null;
  try {
    meta = JSON.parse(readFileSync(join(folder, BERKAS_META), 'utf8'));
  } catch {
    meta = null;
  }

  const buang = new Set();
  const services = saring(tiket.nilai, BERKAS_TABEL.services, DIBACA_TIKET, buang);
  const inventory = saring(barang.nilai, BERKAS_TABEL.inventory, DIBACA_BARANG, buang);
  if (services.length === 0) throw new Error(`${BERKAS_TABEL.services} tidak memuat tiket. Ulangi ekspor.`);

  const jumlah = meta?.jumlah;
  if (jumlah && (jumlah.services !== services.length || jumlah.inventory_items !== inventory.length)) {
    throw new Error('Jumlah baris di berkas tidak sama dengan meta.json (ekspor terpotong atau berkasnya tertukar?). Ulangi ekspor.');
  }

  const diekspor = typeof meta?.diekspor === 'string' ? meta.diekspor : new Date(Math.max(
    ...Object.values(BERKAS_TABEL).map((n) => statSync(join(folder, n)).mtimeMs),
  )).toISOString();

  const hash = createHash('sha256');
  for (const [nama, { mentah }] of [[BERKAS_TABEL.services, tiket], [BERKAS_TABEL.inventory, barang], [BERKAS_TABEL.organisasi, organisasi]]) {
    hash.update(`${nama}\0`).update(mentah).update('\0');
  }

  const data = periksaBackup({
    app: BACKUP_APP,
    version: 1,
    exportedAt: diekspor,
    labelSumber: 'ekspor tabel',
    kolomDiabaikan: [...buang].sort(),
    organization: { settings: ambilPengaturan(organisasi.nilai) },
    collections: { services, inventory },
  });
  return { data, sidikJari: hash.digest('hex') };
}
