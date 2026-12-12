#!/usr/bin/env node
/**
 * Langkah 2 data lama (L-104): usulan yang sudah diperiksa menjadi `data-lama.sql`.
 *   node scripts/data-lama/buat-sql.mjs <backup.json> <folder-hasil>
 *   node scripts/data-lama/buat-sql.mjs --tabel <folder-tabel> <folder-hasil>
 * Memakai sumber yang sama dengan langkah 1; SQL-nya dijalankan di Supabase setelah Pemilik menyetujui CSV.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bacaCsv } from './csv.mjs';
import { bangunSql } from './sql.mjs';
import { bacaArgumen, bacaSumber } from './sumber.mjs';

function bacaBerkas(folder, nama, kolomWajib) {
  let teks;
  try {
    teks = readFileSync(join(folder, nama), 'utf8');
  } catch {
    throw new Error(`${nama} tidak ada di ${folder}. Jalankan usulan.mjs dulu.`);
  }
  const { kolom, baris } = bacaCsv(teks);
  const hilang = kolomWajib.filter((k) => !kolom.includes(k));
  if (hilang.length > 0) throw new Error(`${nama}: kolom ${hilang.join(', ')} tidak ada. Jangan mengubah baris judul.`);
  return baris;
}

function utama(argumen) {
  const arg = bacaArgumen(argumen);
  if (!arg) {
    console.error('Pemakaian: node scripts/data-lama/buat-sql.mjs <backup.json> <folder-hasil>');
    console.error('       atau: node scripts/data-lama/buat-sql.mjs --tabel <folder-tabel> <folder-hasil>');
    return 2;
  }
  const { folder } = arg;
  try {
    const { data, sidikJari } = bacaSumber(arg);
    const csv = {
      tiket: bacaBerkas(folder, 'usulan-tiket.csv', ['id', 'merek_disetujui', 'jenis_disetujui']),
      part: bacaBerkas(folder, 'usulan-pembelian-luar.csv', ['id', 'urutan', 'nama_part', 'jenis_disetujui']),
      lunas: bacaBerkas(folder, 'lunas-rp0.csv', ['id']),
    };
    const { sql, angka } = bangunSql(data, csv, { sidikJari });
    writeFileSync(join(folder, 'data-lama.sql'), sql);
    console.log(
      [
        `data-lama.sql ditulis di ${folder}`,
        `  Merek diisi: ${angka.merek} tiket`,
        `  Jenis kerusakan diisi: ${angka.jenis} tiket`,
        `  Jenis part diisi: ${angka.part} baris pembelian luar`,
        `  Catatan alasan Rp 0: ${angka.lunas} tiket`,
        'Barang bermodal Rp 0 dan stok minimum TIDAK disentuh SQL: isi lewat Kasir & Stok.',
      ].join('\n'),
    );
    return 0;
  } catch (galat) {
    console.error(`GAGAL: ${galat.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = utama(process.argv.slice(2));
}
