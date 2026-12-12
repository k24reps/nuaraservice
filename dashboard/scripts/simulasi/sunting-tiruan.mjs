#!/usr/bin/env node
/**
 * Meniru Pemilik menyunting CSV usulan (dipakai jalankan-data-lama.sh): NS-1004 diisi "asus" (disimpan seperti
 * Google Sheets, pemisah koma), baris "Biaya jasa luar" diisi "Jasa luar", NS-1013 dikeluarkan dari lunas-rp0.csv.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bacaCsv } from '../data-lama/csv.mjs';

const folder = process.argv[2];
if (!folder) {
  console.error('Pemakaian: node sunting-tiruan.mjs <folder-hasil>');
  process.exit(2);
}

const baca = (nama) => bacaCsv(readFileSync(join(folder, nama), 'utf8'));
const kutip = (v) => (/[",\r\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const tulisKoma = (nama, { kolom, baris }) => {
  const garis = [kolom.map(kutip).join(',')];
  for (const b of baris) garis.push(kolom.map((k) => kutip(b[k] ?? '')).join(','));
  writeFileSync(join(folder, nama), `${garis.join('\n')}\n`);
};

const tiket = baca('usulan-tiket.csv');
const b1004 = tiket.baris.find((b) => b.no_tiket === 'NS-1004');
if (!b1004) throw new Error('NS-1004 tidak ada di usulan-tiket.csv');
b1004.merek_disetujui = 'asus';
tulisKoma('usulan-tiket.csv', tiket);

const part = baca('usulan-pembelian-luar.csv');
const jasa = part.baris.find((b) => b.nama_part === 'Biaya jasa luar');
if (!jasa) throw new Error('baris "Biaya jasa luar" tidak ada di usulan-pembelian-luar.csv');
jasa.jenis_disetujui = 'Jasa luar';
tulisKoma('usulan-pembelian-luar.csv', part);

const lunas = baca('lunas-rp0.csv');
const sisa = lunas.baris.filter((b) => b.no_tiket !== 'NS-1013');
if (sisa.length === lunas.baris.length) throw new Error('NS-1013 tidak ada di lunas-rp0.csv');
tulisKoma('lunas-rp0.csv', { kolom: lunas.kolom, baris: sisa });
console.log('Sunting tiruan Pemilik selesai.');
