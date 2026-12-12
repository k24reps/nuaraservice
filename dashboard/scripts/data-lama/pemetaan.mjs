/**
 * Pemetaan data lama ke format baru (L-104): fungsi murni. Tiap `usul*` mengembalikan `{ nilai, keyakinan, kandidat }`;
 * 'ragu' berarti nilai KOSONG dan dugaannya hanya ada di `kandidat` (P51.2).
 */
import { ATURAN_KERUSAKAN, ATURAN_PART, KELUARGA, KELUHAN_BAWAAN, MEREK } from './kamus.mjs';

/** Huruf kecil, tanpa aksen, hanya a-z0-9 dipisah satu spasi: bentuk yang dipakai semua pola kamus. */
export function normal(teks) {
  return String(teks ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const rapat = (teks) => String(teks ?? '').replace(/\s+/g, ' ').trim();

/**
 * Satu ejaan per kata: ejaan yang paling sering muncul menang (sama dengan `brandSuggestions` di aplikasi).
 * Bila seri, yang memuat huruf kapital menang ("Asus" mengalahkan "asus"), baru urutan abjad.
 */
export function petaEjaan(daftar) {
  const hitung = new Map();
  for (const mentah of daftar) {
    const v = rapat(mentah);
    if (!v) continue;
    const k = v.toLowerCase();
    const ejaan = hitung.get(k) ?? new Map();
    ejaan.set(v, (ejaan.get(v) ?? 0) + 1);
    hitung.set(k, ejaan);
  }
  const hasil = new Map();
  for (const [k, ejaan] of hitung) {
    const kapital = (t) => (t.match(/\p{Lu}/gu) ?? []).length;
    const [menang] = [...ejaan.entries()].sort((a, b) => b[1] - a[1] || kapital(b[0]) - kapital(a[0]) || a[0].localeCompare(b[0]))[0];
    hasil.set(k, menang);
  }
  return hasil;
}

/** Keluarga perangkat dari nama kategori ('laptop' | 'hp' | 'rt' | 'printer'), atau null bila tak dikenali. */
export function keluargaPerangkat(kategori) {
  const kata = normal(kategori).split(' ');
  const ada = (...cari) => cari.some((c) => kata.includes(c));
  if (ada('printer', 'scanner', 'fotokopi')) return KELUARGA.PRINTER;
  if (ada('laptop', 'pc', 'notebook', 'netbook', 'komputer', 'computer')) return KELUARGA.LAPTOP;
  if (ada('hp', 'tablet', 'smartphone', 'phone', 'ponsel', 'handphone', 'android')) return KELUARGA.HP;
  if (ada('elektronik', 'tv', 'televisi', 'rumah', 'tangga', 'kulkas')) return KELUARGA.RT;
  return null;
}

const regKata = (kata) => new RegExp(`\\b${kata.split(' ').join('\\s+')}\\b`);

/** Merek yang tersebut di teks normal: `kuat` (nama merek atau seri khasnya) dan `lemah` (nomor seri saja). */
function merekDiTeks(teks, famili) {
  const kuat = [];
  const lemah = [];
  for (const m of MEREK) {
    if (famili && !m.famili.includes(famili)) continue;
    if (m.kata.some((k) => regKata(k).test(teks)) || (m.pola ?? []).some((p) => p.test(teks))) kuat.push(m.nama);
    else if ((m.lemah ?? []).some((p) => p.test(teks))) lemah.push(m.nama);
  }
  return { kuat, lemah };
}

/**
 * Merek dari tulisan perangkat. Dua merek berbeda dalam satu tulisan = ragu. Kategori yang tak dikenali
 * (jenis kustom) selalu ragu, karena "HP" bisa berarti handphone atau Hewlett-Packard.
 */
export function usulMerek({ kategori, device, complaint }, { ejaan } = {}) {
  const famili = keluargaPerangkat(kategori);
  const eja = (nama) => ejaan?.get(nama.toLowerCase()) ?? nama;
  const dari = (teks) => {
    const { kuat, lemah } = merekDiTeks(normal(teks), famili);
    return { kuat, semua: [...new Set([...kuat, ...lemah])] };
  };

  const dev = dari(device);
  if (dev.semua.length > 0) {
    const pasti = famili !== null && dev.kuat.length === 1 && dev.semua.length === 1;
    return pasti
      ? { nilai: eja(dev.kuat[0]), keyakinan: 'yakin', kandidat: [] }
      : { nilai: '', keyakinan: 'ragu', kandidat: dev.semua.map(eja) };
  }
  const kel = dari(complaint);
  if (kel.semua.length > 0) return { nilai: '', keyakinan: 'ragu', kandidat: kel.semua.map(eja) };
  return { nilai: '', keyakinan: 'kosong', kandidat: [] };
}

/**
 * Daftar keluhan yang tampil di form untuk satu jenis perangkat. Cermin `resolveComplaints`
 * (src/lib/business/complaints.ts): daftar tersimpan menang, lalu isi awal tiga jenis bawaan, lalu daftar umum.
 */
export function keluhanKategori(kategori, tersimpan, umum) {
  if (kategori) {
    const sendiri = tersimpan?.[kategori];
    if (Array.isArray(sendiri)) return sendiri.filter((v) => typeof v === 'string' && v.trim() !== '');
    const awal = KELUHAN_BAWAAN[kategori];
    if (awal) return [...awal];
  }
  return Array.isArray(umum) ? [...umum] : [];
}

/** Cermin `hasSegment` (deviceBrand.ts) tanpa peka huruf: keluhan ditulis "a, b, c" dan chip = satu potongan. */
function adaPotongan(keluhan, chip) {
  const k = rapat(keluhan).toLowerCase();
  const c = rapat(chip).toLowerCase();
  if (!c) return false;
  return k === c || k.startsWith(`${c}, `) || k.endsWith(`, ${c}`) || k.includes(`, ${c}, `);
}

const KATA_UMUM = new Set([
  'atau', 'dan', 'yang', 'tidak', 'rusak', 'bermasalah', 'ganti', 'servis', 'service', 'perbaikan',
  'dengan', 'untuk', 'pada', 'dari', 'biasa', 'mati', 'masalah', 'bisa', 'sudah', 'sendiri',
]);

/** Chip kustom Pemilik tanpa aturan khusus: lemah bila semua kata bermaknanya ada di keluhan. */
function cocokUmum(chip, tokenKeluhan) {
  const penting = normal(chip).split(' ').filter((t) => t.length >= 4 && !KATA_UMUM.has(t));
  return penting.length > 0 && penting.every((t) => tokenKeluhan.has(t));
}

function cocokAlternatif(alt, hayKeluhan, hayLengkap) {
  return Array.isArray(alt) ? alt.every((p) => p.test(hayLengkap)) : alt.test(hayKeluhan);
}

/**
 * Jenis kerusakan dari keluhan lama. `chips` = daftar keluhan jenis perangkat itu (`keluhanKategori`):
 * hanya teks chip yang ditawarkan, karena itu persis yang ditampilkan form baru. Potongan keluhan yang
 * sama dengan teks chip = yakin; aturan kuat kamus = yakin; aturan lemah = kandidat.
 */
export function usulJenisKerusakan({ device, complaint }, { chips }) {
  const hayKeluhan = normal(complaint);
  const hayLengkap = `${normal(device)} ${hayKeluhan}`;
  const tokenKeluhan = new Set(hayKeluhan.split(' ').filter(Boolean));
  const nilai = [];
  const kandidat = [];
  for (const chip of chips) {
    const aturan = ATURAN_KERUSAKAN[chip];
    const kuat = adaPotongan(complaint, chip) || (aturan?.kuat ?? []).some((a) => cocokAlternatif(a, hayKeluhan, hayLengkap));
    if (kuat) {
      nilai.push(chip);
      continue;
    }
    const lemah = aturan
      ? (aturan.lemah ?? []).some((a) => cocokAlternatif(a, hayKeluhan, hayLengkap))
      : cocokUmum(chip, tokenKeluhan);
    if (lemah) kandidat.push(chip);
  }
  const keyakinan = nilai.length > 0 ? 'yakin' : kandidat.length > 0 ? 'ragu' : 'kosong';
  return { nilai, keyakinan, kandidat };
}

/**
 * Jenis part dari nama baris pembelian luar. `kategoriStok` = peta nama barang (normal) ke kategorinya di
 * Stok: dipakai hanya sebagai kandidat bila kata kunci tak menemukan apa pun.
 */
export function usulJenisPart({ name }, { ejaan, kategoriStok } = {}) {
  const eja = (jenis) => ejaan?.get(jenis.toLowerCase()) ?? jenis;
  const teks = normal(name);
  const kuat = ATURAN_PART.filter((r) => (r.kuat ?? []).some((p) => p.test(teks))).map((r) => r.jenis);
  const adaKuat = new Set(kuat);
  const bersih = ATURAN_PART.filter((r) => adaKuat.has(r.jenis) && !(r.kalahDari ?? []).some((j) => adaKuat.has(j))).map(
    (r) => r.jenis,
  );
  if (bersih.length === 1) return { nilai: eja(bersih[0]), keyakinan: 'yakin', kandidat: [] };
  if (bersih.length > 1) return { nilai: '', keyakinan: 'ragu', kandidat: bersih.map(eja) };
  const lemah = ATURAN_PART.filter((r) => (r.lemah ?? []).some((p) => p.test(teks))).map((r) => r.jenis);
  if (lemah.length > 0) return { nilai: '', keyakinan: 'ragu', kandidat: lemah.map(eja) };
  const stok = kategoriStok?.get(teks);
  if (stok) return { nilai: '', keyakinan: 'ragu', kandidat: [stok] };
  return { nilai: '', keyakinan: 'kosong', kandidat: [] };
}
