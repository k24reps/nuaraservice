/**
 * Jenis part pada Pembelian Luar (PRD F-09.10, L-102, P49). Baris pembelian luar menyimpan satu jenis
 * ("LCD", "Baterai") di kunci JSONB `partType`, supaya Laporan menghitung "Beli LCD" dan "LCD" sebagai
 * part yang sama. Isiannya diketik bebas dengan saran, sama dengan Merek (deviceBrand.ts): fungsi di sini
 * murni, form hanya memanggilnya.
 */

export const PART_TYPE_MAX = 60;

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();
const key = (s: string) => squeeze(s).toLowerCase();

/** Sama dengan ejaan yang sudah dipakai (tanpa peka huruf besar/kecil); jenis baru dipakai apa adanya. */
export function canonicalPartType(input: string, known: readonly string[]): string {
  const v = squeeze(input).slice(0, PART_TYPE_MAX);
  if (!v) return '';
  return known.find((k) => key(k) === key(v)) ?? v;
}

/** Subset tiket yang dibaca untuk saran: hanya baris pembelian luar yang punya jenis. */
interface PartTypeSource {
  spareparts: readonly { kind?: string; partType?: string }[];
}

interface Candidate {
  spellings: Map<string, number>;
  used: number;
  stocked: number;
}

/**
 * Jenis part dari pembelian luar sebelumnya dan kategori barang di Stok, urut paling sering dipakai di
 * pembelian luar, lalu paling banyak barangnya di Stok. Satu jenis, satu ejaan: ejaan yang paling banyak
 * muncul menang. `term` menyaring (mengandung, tanpa peka huruf); jenis yang sudah persis seperti isian
 * tidak ditawarkan lagi.
 */
export function partTypeSuggestions(
  services: readonly PartTypeSource[],
  stockCategories: readonly string[],
  term: string,
  limit = 6,
): string[] {
  const byKey = new Map<string, Candidate>();
  const entry = (name: string): Candidate => {
    const k = key(name);
    const cur = byKey.get(k) ?? { spellings: new Map(), used: 0, stocked: 0 };
    cur.spellings.set(name, (cur.spellings.get(name) ?? 0) + 1);
    byKey.set(k, cur);
    return cur;
  };
  for (const s of services) {
    for (const p of s.spareparts) {
      if (p.kind !== 'manual') continue;
      const name = squeeze(p.partType ?? '');
      if (name) entry(name).used += 1;
    }
  }
  for (const c of stockCategories) {
    const name = squeeze(c ?? '');
    if (name) entry(name).stocked += 1;
  }
  const needle = key(term);
  const ranked = [...byKey.entries()]
    .map(([k, e]) => {
      const [name] = [...e.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return { k, name, used: e.used, stocked: e.stocked };
    })
    .filter((r) => !needle || r.k.includes(needle))
    .filter((r) => r.name !== squeeze(term))
    .sort((a, b) => b.used - a.used || b.stocked - a.stocked || a.name.localeCompare(b.name));
  return ranked.slice(0, limit).map((r) => r.name);
}

/** Ejaan jenis part yang sudah dipakai (bahan `canonicalPartType`). */
export function knownPartTypes(services: readonly PartTypeSource[], stockCategories: readonly string[]): string[] {
  return partTypeSuggestions(services, stockCategories, '', Number.MAX_SAFE_INTEGER);
}
