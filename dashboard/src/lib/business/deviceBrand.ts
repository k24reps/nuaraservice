import { DEVICE_HP, DEVICE_LAPTOP } from './complaints';

/**
 * Merek, model, dan jenis kerusakan saat unit diterima (PRD F-01.13, L-99).
 *
 * `services.device` tetap SATU tulisan ("Samsung Galaxy A52"): daftar, nota, WA, dan pencarian
 * membacanya apa adanya. Merek disimpan juga di kolom sendiri supaya Laporan bisa mengelompokkan
 * tanpa menebak dari teks bebas. Semua fungsi di sini murni; form dan Pengaturan hanya memanggilnya.
 */

export const DEVICE_HP_TABLET = 'HP/Tablet';

/** Jenis yang mewajibkan merek bila Pemilik belum mengubah saklarnya (keputusan Pemilik, P46). */
export const DEFAULT_BRAND_REQUIRED: readonly string[] = [DEVICE_LAPTOP, DEVICE_HP_TABLET, DEVICE_HP];

export const BRAND_MAX = 60;
export const DAMAGE_TYPE_MAX = 80;
export const DAMAGE_TYPES_MAX = 12;

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();
const key = (s: string) => squeeze(s).toLowerCase();

/** Merek tanpa spasi ganda dan spasi tepi, ejaan aslinya dipertahankan (kunci penggabungan = `toLowerCase()`). */
export function normalizeBrand(s: string): string {
  return squeeze(s);
}

/**
 * Apakah jenis perangkat ini mewajibkan merek. `saved` = daftar jenis yang disaklar Pemilik
 * (`settings.brandRequiredCategories`); tanpa daftar tersimpan, nilai awal berlaku. Daftar kosong
 * yang tersimpan berarti Pemilik sengaja mematikan semuanya. Jenis kosong tidak mewajibkan apa pun.
 */
export function isBrandRequired(category: string, saved?: readonly string[] | null): boolean {
  const k = key(category);
  if (!k) return false;
  const list = Array.isArray(saved) ? saved : DEFAULT_BRAND_REQUIRED;
  return list.some((c) => typeof c === 'string' && key(c) === k);
}

/** Tulisan perangkat satu baris: "Samsung" + "Galaxy A52" = "Samsung Galaxy A52", tanpa menggandakan merek. */
export function composeDevice(brand: string, model: string): string {
  const b = squeeze(brand);
  const m = squeeze(model);
  if (!b) return m;
  if (!m) return b;
  const bk = b.toLowerCase();
  const mk = m.toLowerCase();
  if (mk === bk) return b;
  // Model sudah diawali merek ("Samsung Galaxy A52"): ejaan merek dari isian Merek yang dipakai.
  if (mk.startsWith(`${bk} `)) return `${b}${m.slice(b.length)}`;
  return `${b} ${m}`;
}

/** Kebalikan `composeDevice` untuk form ubah tiket. Tiket lama tanpa merek: Model berisi tulisan lama utuh. */
export function modelOf(device: string, brand: string): string {
  const d = squeeze(device);
  const b = squeeze(brand);
  if (!b) return d;
  const dk = d.toLowerCase();
  const bk = b.toLowerCase();
  if (dk === bk || !dk.startsWith(`${bk} `)) return d;
  return d.slice(b.length).trim();
}

/** Sama dengan ejaan yang sudah ada di tiket lain (tanpa peka huruf besar/kecil); merek baru dipakai apa adanya. */
export function canonicalBrand(input: string, known: readonly string[]): string {
  const b = squeeze(input).slice(0, BRAND_MAX);
  if (!b) return '';
  const hit = known.find((k) => key(k) === key(b));
  return hit ?? b;
}

/** Subset tiket yang dibaca untuk saran merek. */
interface BrandSource {
  brand?: string;
  category: string;
}

/**
 * Merek dari tiket sebelumnya, urut paling sering dipakai. Satu merek, satu ejaan: ejaan yang paling
 * banyak muncul menang ("Samsung" mengalahkan "samsung"). Jenis yang sedang dipilih didahulukan, lalu
 * jenis lain. `term` menyaring (mengandung, tanpa peka huruf); merek yang sudah persis seperti isian
 * tidak ditawarkan lagi.
 */
export function brandSuggestions(
  services: readonly BrandSource[],
  category: string,
  term: string,
  limit = 6,
): string[] {
  const catKey = key(category);
  const byKey = new Map<string, { spellings: Map<string, number>; here: number; all: number }>();
  for (const s of services) {
    const b = squeeze(s.brand ?? '');
    if (!b) continue;
    const k = b.toLowerCase();
    const entry = byKey.get(k) ?? { spellings: new Map(), here: 0, all: 0 };
    entry.spellings.set(b, (entry.spellings.get(b) ?? 0) + 1);
    entry.all += 1;
    if (catKey && key(s.category) === catKey) entry.here += 1;
    byKey.set(k, entry);
  }
  const needle = key(term);
  const ranked = [...byKey.entries()]
    .map(([k, e]) => {
      const [name] = [...e.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return { k, name, here: e.here, all: e.all };
    })
    .filter((r) => !needle || r.k.includes(needle))
    .filter((r) => r.name !== squeeze(term))
    .sort((a, b) => b.here - a.here || b.all - a.all || a.name.localeCompare(b.name));
  return ranked.slice(0, limit).map((r) => r.name);
}

/** Ejaan merek yang dipakai tiket lain (bahan `canonicalBrand`). */
export function knownBrands(services: readonly BrandSource[]): string[] {
  return brandSuggestions(services, '', '', Number.MAX_SAFE_INTEGER);
}

/**
 * Pilihan jenis kerusakan yang tampil: daftar keluhan jenis perangkat itu, lalu jenis yang sudah
 * terpilih tetapi tak ada di daftar (jenis perangkat diganti, atau daftar disunting) supaya tetap
 * bisa dilepas.
 */
export function damageChoices(template: readonly string[], selected: readonly string[]): string[] {
  const out = [...template];
  for (const s of selected) if (!out.includes(s)) out.push(s);
  return out;
}

/** Hapus satu teks dari keluhan yang ditulis "a, b, c" tanpa memecah menurut koma (teks bisa memuat koma). */
function withoutSegment(complaint: string, type: string): string {
  const c = complaint.trim();
  if (c === type) return '';
  if (c.startsWith(`${type}, `)) return c.slice(type.length + 2);
  if (c.endsWith(`, ${type}`)) return c.slice(0, c.length - type.length - 2);
  const mid = `, ${type}, `;
  const at = c.indexOf(mid);
  if (at >= 0) return `${c.slice(0, at)}, ${c.slice(at + mid.length)}`;
  return c;
}

function hasSegment(complaint: string, type: string): boolean {
  const c = complaint.trim();
  return c === type || c.startsWith(`${type}, `) || c.endsWith(`, ${type}`) || c.includes(`, ${type}, `);
}

/**
 * Ketuk satu chip jenis kerusakan. Dipilih: jenisnya tercatat dan teksnya ikut ke Keluhan (seperti chip
 * keluhan cepat sebelumnya, tanpa menggandakan). Dilepas: tanda hilang dan teks itu dihapus dari Keluhan
 * bila masih utuh; teks yang sudah disunting staf dibiarkan.
 */
export function toggleDamageType(
  selected: readonly string[],
  complaint: string,
  type: string,
): { damageTypes: string[]; complaint: string } {
  if (selected.includes(type)) {
    return { damageTypes: selected.filter((s) => s !== type), complaint: withoutSegment(complaint, type) };
  }
  if (selected.length >= DAMAGE_TYPES_MAX) return { damageTypes: [...selected], complaint };
  const trimmed = complaint.trim();
  const next = hasSegment(trimmed, type) ? trimmed : trimmed ? `${trimmed}, ${type}` : type;
  return { damageTypes: [...selected, type], complaint: next };
}

/** Bersihkan sebelum disimpan: teks tak kosong, tanpa kembar (peka huruf), dipangkas, dibatasi jumlahnya. */
export function cleanDamageTypes(types: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const t of types ?? []) {
    if (typeof t !== 'string') continue;
    const v = squeeze(t).slice(0, DAMAGE_TYPE_MAX);
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= DAMAGE_TYPES_MAX) break;
  }
  return out;
}
