/**
 * CSV untuk alat data lama (L-104): pemisah titik koma dan BOM UTF-8, supaya Excel berbahasa Indonesia
 * membukanya benar. Pembaca mendeteksi koma atau titik koma dari baris judul (hasil simpan Google Sheets).
 */

const BOM = '﻿';
const PEMISAH = ';';

/** Sel yang berawalan = + - @ dibaca Excel sebagai rumus; awali apostrof agar tampil sebagai teks. */
const AWAL_RUMUS = /^[=+\-@\t\r]/;

export function netralkanSel(nilai) {
  const s = nilai == null ? '' : String(nilai);
  return AWAL_RUMUS.test(s) ? `'${s}` : s;
}

/** Kebalikan `netralkanSel` untuk sel yang dibaca kembali setelah disunting di Excel. */
export function bukaSel(nilai) {
  const s = nilai == null ? '' : String(nilai);
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

function kutip(sel) {
  const s = netralkanSel(sel);
  return /[;,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** `kolom` = daftar nama kolom berurutan; `baris` = daftar objek. Baris diakhiri CRLF seperti Excel. */
export function tulisCsv(kolom, baris) {
  const garis = [kolom.map(kutip).join(PEMISAH)];
  for (const b of baris) garis.push(kolom.map((k) => kutip(b[k])).join(PEMISAH));
  return `${BOM}${garis.join('\r\n')}\r\n`;
}

/** Pecah teks CSV menjadi sel mentah menurut RFC 4180 dengan pemisah tertentu. */
function pecah(teks, pemisah) {
  const hasil = [];
  let baris = [];
  let sel = '';
  let dalamKutip = false;
  for (let i = 0; i < teks.length; i += 1) {
    const c = teks[i];
    if (dalamKutip) {
      if (c === '"') {
        if (teks[i + 1] === '"') {
          sel += '"';
          i += 1;
        } else dalamKutip = false;
      } else sel += c;
    } else if (c === '"' && sel === '') dalamKutip = true;
    else if (c === pemisah) {
      baris.push(sel);
      sel = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && teks[i + 1] === '\n') i += 1;
      baris.push(sel);
      sel = '';
      hasil.push(baris);
      baris = [];
    } else sel += c;
  }
  if (dalamKutip) throw new Error('CSV rusak: tanda kutip tidak ditutup.');
  if (sel !== '' || baris.length > 0) {
    baris.push(sel);
    hasil.push(baris);
  }
  return hasil;
}

/** Pemisah dipilih dari baris judul: yang lebih banyak muncul di luar kutip menang (seri = titik koma). */
function deteksiPemisah(teks) {
  const judul = teks.split(/\r?\n/, 1)[0] ?? '';
  const titikKoma = (judul.match(/;/g) ?? []).length;
  const koma = (judul.match(/,/g) ?? []).length;
  return koma > titikKoma ? ',' : PEMISAH;
}

/** Hasil `{kolom: string[], baris: Record<string,string>[]}`; baris kosong sama sekali dilewati. */
export function bacaCsv(teks) {
  const bersih = teks.startsWith(BOM) ? teks.slice(1) : teks;
  if (bersih.trim() === '') return { kolom: [], baris: [] };
  const sel = pecah(bersih, deteksiPemisah(bersih));
  const kolom = sel[0].map((k) => k.trim());
  const baris = [];
  for (const mentah of sel.slice(1)) {
    if (mentah.every((v) => v.trim() === '')) continue;
    const obj = {};
    kolom.forEach((k, i) => {
      obj[k] = bukaSel(mentah[i] ?? '');
    });
    baris.push(obj);
  }
  return { kolom, baris };
}
