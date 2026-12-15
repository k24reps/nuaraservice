/**
 * Keadaan stok barang untuk Kasir & Stok, badge sidebar, dan peringatan
 * Dashboard. Ketiganya menampilkan angka yang sama, jadi aturannya satu di
 * sini. nav_counts (0081) menghitung ulang di server dengan aturan yang sama
 * persis: habis = stok <= 0, menipis = 0 < stok <= stok minimum.
 */

interface Stocked {
  stock: number;
  minStock: number;
}

export type StockState = 'out' | 'low' | 'ok';
/**
 * Saringan di strip ringkasan: Semua, Menipis, Habis, dan Modal belum diisi (L-103, P50.3).
 * Yang terakhir bukan keadaan stok dan tak ada di nav_counts maupun `?stock=`; ia hanya
 * menyaring barang bermodal Rp 0 untuk Pemilik dan Admin.
 */
export type StockFilter = 'all' | 'low' | 'out' | 'nocost';

/**
 * Modal (HPP) Rp 0 = belum diisi: laba barang itu terhitung penuh. `costPrice` yang tak ada
 * (data yang tak memuat modal) bukan "belum diisi", jadi tak ikut tertandai.
 */
export function needsCost(item: { costPrice?: number }): boolean {
  return item.costPrice !== undefined && item.costPrice <= 0;
}

/** Satu aturan untuk saringan strip: dipakai daftar kartu dan hitungan chip kategori. */
export function matchesStockFilter(item: Stocked & { costPrice?: number }, filter: StockFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'nocost') return needsCost(item);
  return stockState(item) === filter;
}

export function stockState(item: Stocked): StockState {
  if (item.stock <= 0) return 'out';
  if (item.stock <= item.minStock) return 'low';
  return 'ok';
}

/** Nilai `?stock=` dari tautan Dashboard, alamat lama /inventory, dan kartu Laporan (`nocost`, L-106). */
export function parseStockFilter(value: string | null): StockFilter {
  return value === 'low' || value === 'out' || value === 'nocost' ? value : 'all';
}

export interface StockSummary {
  total: number;
  low: number;
  out: number;
  /** Modal tertanam di stok (HPP × stok). Hanya untuk owner/admin. */
  value: number;
  /** Barang bermodal Rp 0 (L-103). Hanya untuk owner/admin. */
  noCost: number;
}

export function stockSummary(items: (Stocked & { costPrice: number })[]): StockSummary {
  let low = 0;
  let out = 0;
  let value = 0;
  let noCost = 0;
  for (const item of items) {
    const state = stockState(item);
    if (state === 'out') out++;
    else if (state === 'low') low++;
    if (needsCost(item)) noCost++;
    value += item.costPrice * Math.max(0, item.stock);
  }
  return { total: items.length, low, out, value, noCost };
}

interface CatalogItem extends Stocked {
  name: string;
  category: string;
  sku?: string | null;
  costPrice?: number;
}

/** Cocok bila kata kunci ada di nama, kategori, atau SKU (huruf besar/kecil sama). */
export function matchesCatalogQuery(item: CatalogItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  return (
    !q ||
    item.name.toLowerCase().includes(q) ||
    item.category.toLowerCase().includes(q) ||
    (item.sku ?? '').toLowerCase().includes(q)
  );
}

/**
 * Urutan katalog. Semua: yang bisa dijual dulu, barang habis di belakang
 * (tetap tampil, redup) supaya kasir tak mengira barangnya tak terdaftar.
 * Menipis: stok paling sedikit dulu, itu yang paling mendesak dibeli.
 * Di luar itu urutan asal dipertahankan.
 */
export function sortCatalog<T extends Stocked>(items: T[], filter: StockFilter): T[] {
  if (filter === 'low') return [...items].sort((a, b) => a.stock - b.stock);
  return [...items].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
}

/** Saring keadaan stok, lalu kategori dan kata kunci, lalu urutkan. */
export function filterCatalog<T extends CatalogItem>(
  items: T[],
  opts: { stock: StockFilter; query: string; inCategory?: (item: T) => boolean },
): T[] {
  const { stock, query, inCategory } = opts;
  return sortCatalog(
    items.filter(
      (i) =>
        matchesStockFilter(i, stock) &&
        (!inCategory || inCategory(i)) &&
        matchesCatalogQuery(i, query),
    ),
    stock,
  );
}
