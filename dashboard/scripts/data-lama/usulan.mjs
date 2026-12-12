#!/usr/bin/env node
/**
 * Langkah 1 data lama (L-104): membaca Backup atau ekspor tabel baca-saja dan menulis usulan sebagai CSV;
 * tidak tersambung ke database.
 *   node scripts/data-lama/usulan.mjs <backup.json> <folder-hasil>
 *   node scripts/data-lama/usulan.mjs --tabel <folder-tabel> <folder-hasil>
 * Hasil memuat teks keluhan pelanggan (tanpa nama dan nomor WA): simpan di luar repo.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AWALAN_RP0, aktif, pengaturan } from './backup.mjs';
import { tulisCsv } from './csv.mjs';
import { keluhanKategori, normal, petaEjaan, usulJenisKerusakan, usulJenisPart, usulMerek } from './pemetaan.mjs';
import { bacaArgumen, bacaSumber } from './sumber.mjs';

export const KOLOM_TIKET = [
  'id', 'no_tiket', 'tanggal', 'status', 'kategori', 'perangkat', 'keluhan',
  'merek_usulan', 'merek_keyakinan', 'merek_kandidat',
  'jenis_usulan', 'jenis_keyakinan', 'jenis_kandidat',
  'merek_disetujui', 'jenis_disetujui',
];
export const KOLOM_PART = [
  'id', 'no_tiket', 'tanggal', 'status', 'urutan', 'nama_part', 'jumlah', 'modal_satuan',
  'jenis_usulan', 'jenis_keyakinan', 'jenis_kandidat', 'jenis_disetujui',
];
export const KOLOM_LUNAS = ['id', 'no_tiket', 'tanggal', 'kategori', 'perangkat', 'catatan_yang_ditulis'];
export const KOLOM_BARANG = ['id', 'nama', 'sku', 'kategori', 'stok', 'stok_minimum', 'modal', 'harga_jual', 'perlu_diisi'];

/** Pemisah beberapa jenis kerusakan dalam satu sel; ikut dibaca buat-sql.mjs. */
export const PEMISAH_JENIS = ' | ';

/** Teks catatan riwayat internal untuk tiket Lunas Rp 0 lama (keputusan Pemilik P51.3). */
export const ALASAN_LAMA = 'alasan tidak tercatat (data lama)';
export const CATATAN_LAMA = `Biaya final Rp 0: ${ALASAN_LAMA}`;

const rapat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const tanggal = (iso) => (typeof iso === 'string' ? iso.slice(0, 10) : '');
const bilangan = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);

/** Tiket Lunas, biaya final Rp 0, bukan klaim garansi, yang riwayatnya belum punya alasan Rp 0. */
export function perluAlasanRp0(s) {
  if (s.status !== 'lunas' || bilangan(s.finalCost) !== 0 || s.warrantyClaimOf) return false;
  const riwayat = Array.isArray(s.history) ? s.history : [];
  return !riwayat.some((h) => typeof h?.note === 'string' && h.note.trim().toLowerCase().startsWith(AWALAN_RP0));
}

/** Pure: Backup atau hasil `bacaTabel` (objek) menjadi baris-baris usulan dan ringkasan angka. */
export function bangunUsulan(data) {
  const koleksi = data.collections;
  const tiket = aktif(koleksi.services);
  const stok = aktif(koleksi.inventory);
  const { keluhanPerKategori, keluhanUmum } = pengaturan(data);

  const ejaanMerek = petaEjaan(tiket.map((s) => s.brand));
  const bagianPart = tiket.flatMap((s) => (s.spareparts ?? []).filter((p) => p?.kind === 'manual').map((p) => p.partType));
  const ejaanPart = petaEjaan([...bagianPart, ...stok.map((i) => i.category)]);
  const kategoriStok = new Map(stok.filter((i) => rapat(i.category)).map((i) => [normal(i.name), rapat(i.category)]));

  const barisTiket = [];
  const barisPart = [];
  const hitung = { merek: { yakin: 0, ragu: 0, kosong: 0 }, jenis: { yakin: 0, ragu: 0, kosong: 0 }, part: { yakin: 0, ragu: 0, kosong: 0 } };

  for (const s of tiket) {
    const butuhMerek = !rapat(s.brand);
    const butuhJenis = !Array.isArray(s.damageTypes) || s.damageTypes.length === 0;
    if (butuhMerek || butuhJenis) {
      const dasar = { kategori: s.category, device: s.device, complaint: s.complaint };
      const merek = butuhMerek ? usulMerek(dasar, { ejaan: ejaanMerek }) : null;
      const chips = keluhanKategori(s.category, keluhanPerKategori, keluhanUmum);
      const jenis = butuhJenis ? usulJenisKerusakan(dasar, { chips }) : null;
      if (merek) hitung.merek[merek.keyakinan] += 1;
      if (jenis) hitung.jenis[jenis.keyakinan] += 1;
      barisTiket.push({
        id: s.id,
        no_tiket: s.serviceNo,
        tanggal: tanggal(s.createdAt),
        status: s.status,
        kategori: s.category,
        perangkat: s.device,
        keluhan: s.complaint,
        merek_usulan: merek?.nilai ?? '',
        merek_keyakinan: merek ? merek.keyakinan : 'sudah ada',
        merek_kandidat: merek ? merek.kandidat.join(PEMISAH_JENIS) : '',
        jenis_usulan: jenis ? jenis.nilai.join(PEMISAH_JENIS) : '',
        jenis_keyakinan: jenis ? jenis.keyakinan : 'sudah ada',
        jenis_kandidat: jenis ? jenis.kandidat.join(PEMISAH_JENIS) : '',
        merek_disetujui: merek?.nilai ?? '',
        jenis_disetujui: jenis ? jenis.nilai.join(PEMISAH_JENIS) : '',
      });
    }

    (Array.isArray(s.spareparts) ? s.spareparts : []).forEach((p, i) => {
      if (p?.kind !== 'manual' || rapat(p.partType)) return;
      const jenis = usulJenisPart({ name: p.name }, { ejaan: ejaanPart, kategoriStok });
      hitung.part[jenis.keyakinan] += 1;
      barisPart.push({
        id: s.id,
        no_tiket: s.serviceNo,
        tanggal: tanggal(s.createdAt),
        status: s.status,
        urutan: i + 1,
        nama_part: p.name,
        jumlah: bilangan(p.qty),
        modal_satuan: bilangan(p.costPrice),
        jenis_usulan: jenis.nilai,
        jenis_keyakinan: jenis.keyakinan,
        jenis_kandidat: jenis.kandidat.join(PEMISAH_JENIS),
        jenis_disetujui: jenis.nilai,
      });
    });
  }

  const barisLunas = tiket.filter(perluAlasanRp0).map((s) => ({
    id: s.id,
    no_tiket: s.serviceNo,
    tanggal: tanggal(s.createdAt),
    kategori: s.category,
    perangkat: s.device,
    catatan_yang_ditulis: CATATAN_LAMA,
  }));

  const barisBarang = [];
  for (const i of stok) {
    const perlu = [];
    if (Number.isFinite(i.costPrice) && i.costPrice <= 0) perlu.push('modal');
    if (Number.isFinite(i.minStock) && i.minStock <= 0) perlu.push('stok minimum');
    if (perlu.length === 0) continue;
    barisBarang.push({
      id: i.id,
      nama: i.name,
      sku: i.sku,
      kategori: i.category,
      stok: bilangan(i.stock),
      stok_minimum: bilangan(i.minStock),
      modal: bilangan(i.costPrice),
      harga_jual: bilangan(i.sellPrice),
      perlu_diisi: perlu.join(' dan '),
    });
  }

  return {
    barisTiket,
    barisPart,
    barisLunas,
    barisBarang,
    angka: {
      tiketAktif: tiket.length,
      perluDiperiksa: barisTiket.length,
      merek: hitung.merek,
      jenis: hitung.jenis,
      part: hitung.part,
      lunasRp0: barisLunas.length,
      barang: barisBarang.length,
      barangModalNol: barisBarang.filter((b) => b.perlu_diisi.includes('modal')).length,
    },
  };
}

const labelSumber = (data) => data.labelSumber ?? 'Backup';

export function ringkasan(data, hasil) {
  const a = hasil.angka;
  const baris = (nama, h) => `  ${nama}: ${h.yakin} yakin (sudah terisi), ${h.ragu} ragu (kosong, lihat kolom kandidat), ${h.kosong} tanpa petunjuk`;
  return [
    'Usulan penyesuaian data lama (L-104)',
    `${labelSumber(data)} diekspor: ${data.exportedAt ?? 'tidak tercatat'}`,
    `Tiket aktif di ${labelSumber(data)}: ${a.tiketAktif}; perlu merek/jenis kerusakan: ${a.perluDiperiksa}`,
    baris('Merek', a.merek),
    baris('Jenis kerusakan', a.jenis),
    `Baris pembelian luar tanpa jenis part: ${hasil.barisPart.length}`,
    baris('Jenis part', a.part),
    `Tiket Lunas Rp 0 tanpa alasan (akan diberi satu catatan yang sama): ${a.lunasRp0}`,
    `Barang yang modal atau stok minimumnya belum diisi (daftar saja): ${a.barang}, di antaranya modal Rp 0: ${a.barangModalNol}`,
    '',
    'Langkah berikut: periksa kolom merek_disetujui dan jenis_disetujui (usulan-tiket.csv) dan jenis_disetujui (usulan-pembelian-luar.csv).',
    'Hapus baris di lunas-rp0.csv untuk tiket yang tidak boleh diberi catatan. Barang di barang-modal-nol.csv diisi lewat aplikasi.',
    ...(data.kolomDiabaikan?.length ? ['', `Kolom di ekspor yang tidak dibaca alat dan dibuang: ${data.kolomDiabaikan.join(', ')}`] : []),
    '',
  ].join('\n');
}

function utama(argumen) {
  const arg = bacaArgumen(argumen);
  if (!arg) {
    console.error('Pemakaian: node scripts/data-lama/usulan.mjs <backup.json> <folder-hasil>');
    console.error('       atau: node scripts/data-lama/usulan.mjs --tabel <folder-tabel> <folder-hasil>');
    return 2;
  }
  const { folder } = arg;
  try {
    const { data } = bacaSumber(arg);
    const hasil = bangunUsulan(data);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'usulan-tiket.csv'), tulisCsv(KOLOM_TIKET, hasil.barisTiket));
    writeFileSync(join(folder, 'usulan-pembelian-luar.csv'), tulisCsv(KOLOM_PART, hasil.barisPart));
    writeFileSync(join(folder, 'lunas-rp0.csv'), tulisCsv(KOLOM_LUNAS, hasil.barisLunas));
    writeFileSync(join(folder, 'barang-modal-nol.csv'), tulisCsv(KOLOM_BARANG, hasil.barisBarang));
    const teks = ringkasan(data, hasil);
    writeFileSync(join(folder, 'ringkasan.txt'), teks);
    console.log(teks);
    return 0;
  } catch (galat) {
    console.error(`GAGAL: ${galat.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = utama(process.argv.slice(2));
}
