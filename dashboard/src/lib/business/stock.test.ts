import { describe, expect, it } from 'vitest';
import {
  filterCatalog,
  matchesCatalogQuery,
  matchesStockFilter,
  needsCost,
  parseStockFilter,
  sortCatalog,
  stockState,
  stockSummary,
} from './stock';

const item = (name: string, stock: number, minStock: number, extra: Partial<{ category: string; sku: string | null; costPrice: number }> = {}) => ({
  name,
  stock,
  minStock,
  category: extra.category ?? 'Sparepart',
  sku: extra.sku ?? null,
  costPrice: extra.costPrice ?? 0,
});

describe('stockState', () => {
  it('habis = stok <= 0, menipis = 0 < stok <= minimum (sama dengan nav_counts 0081)', () => {
    expect(stockState(item('a', 0, 2))).toBe('out');
    expect(stockState(item('a', -1, 2))).toBe('out');
    expect(stockState(item('a', 2, 2))).toBe('low');
    expect(stockState(item('a', 1, 2))).toBe('low');
    expect(stockState(item('a', 3, 2))).toBe('ok');
    // Minimum 0: barang dengan stok 1 tetap aman.
    expect(stockState(item('a', 1, 0))).toBe('ok');
  });
});

describe('parseStockFilter', () => {
  it('menerima low/out, sisanya Semua (strip tak punya sel "aman")', () => {
    expect(parseStockFilter('low')).toBe('low');
    expect(parseStockFilter('out')).toBe('out');
    expect(parseStockFilter('ok')).toBe('all');
    expect(parseStockFilter(null)).toBe('all');
    expect(parseStockFilter('habis')).toBe('all');
  });
});

describe('stockSummary', () => {
  it('menghitung habis, menipis, dan nilai modal', () => {
    const s = stockSummary([
      item('a', 0, 2, { costPrice: 100 }),
      item('b', 1, 2, { costPrice: 50 }),
      item('c', 5, 2, { costPrice: 10 }),
    ]);
    expect(s).toEqual({ total: 3, out: 1, low: 1, value: 50 + 50, noCost: 0 });
  });

  it('menghitung barang bermodal Rp 0, termasuk yang habis (L-103)', () => {
    const s = stockSummary([
      item('LCD iPhone 12', 2, 1, { costPrice: 0 }),
      item('Baterai A1964', 0, 1, { costPrice: 0 }),
      item('Kabel flexi', 5, 1, { costPrice: 20_000 }),
    ]);
    expect(s.noCost).toBe(2);
    expect(s.total).toBe(3);
  });

  it('stok minus tidak mengurangi nilai stok', () => {
    expect(stockSummary([item('a', -2, 0, { costPrice: 100 })]).value).toBe(0);
  });
});

describe('matchesCatalogQuery', () => {
  const lcd = item('LCD iPhone 12', 2, 1, { category: 'Layar', sku: 'LCD-IP12' });
  it('cocok di nama, kategori, atau SKU tanpa peduli huruf besar', () => {
    expect(matchesCatalogQuery(lcd, 'iphone')).toBe(true);
    expect(matchesCatalogQuery(lcd, 'layar')).toBe(true);
    expect(matchesCatalogQuery(lcd, 'lcd-ip')).toBe(true);
    expect(matchesCatalogQuery(lcd, '  ')).toBe(true);
    expect(matchesCatalogQuery(lcd, 'baterai')).toBe(false);
  });
});

describe('sortCatalog', () => {
  it('Semua: barang habis ke belakang, urutan lain dipertahankan', () => {
    const list = [item('habis', 0, 1), item('b', 3, 1), item('c', 1, 1)];
    expect(sortCatalog(list, 'all').map((i) => i.name)).toEqual(['b', 'c', 'habis']);
  });

  it('Menipis: stok paling sedikit dulu', () => {
    const list = [item('a', 3, 5), item('b', 1, 5), item('c', 2, 5)];
    expect(sortCatalog(list, 'low').map((i) => i.name)).toEqual(['b', 'c', 'a']);
  });
});

describe('filterCatalog', () => {
  const list = [
    item('Baterai A1964', 0, 3, { category: 'Baterai' }),
    item('LCD iPhone 12', 2, 2, { category: 'Layar' }),
    item('SSD 512GB', 10, 4, { category: 'Storage' }),
    item('LCD Samsung A50', 8, 2, { category: 'Layar' }),
  ];

  it('Semua menampilkan barang habis di akhir, tidak disembunyikan', () => {
    expect(filterCatalog(list, { stock: 'all', query: '' }).map((i) => i.name)).toEqual([
      'LCD iPhone 12',
      'SSD 512GB',
      'LCD Samsung A50',
      'Baterai A1964',
    ]);
  });

  it('menggabungkan filter stok, kategori, dan kata kunci', () => {
    const layar = (i: (typeof list)[number]) => i.category === 'Layar';
    expect(filterCatalog(list, { stock: 'all', query: 'lcd', inCategory: layar }).map((i) => i.name)).toEqual([
      'LCD iPhone 12',
      'LCD Samsung A50',
    ]);
    expect(filterCatalog(list, { stock: 'low', query: '', inCategory: layar }).map((i) => i.name)).toEqual([
      'LCD iPhone 12',
    ]);
    expect(filterCatalog(list, { stock: 'out', query: '' }).map((i) => i.name)).toEqual(['Baterai A1964']);
  });
});

describe('needsCost dan saringan "Modal belum diisi" (L-103, P50)', () => {
  it('needsCost: hanya modal yang ada dan <= 0; modal yang tak dimuat bukan "belum diisi"', () => {
    expect(needsCost({ costPrice: 0 })).toBe(true);
    expect(needsCost({ costPrice: -1 })).toBe(true);
    expect(needsCost({ costPrice: 850_000 })).toBe(false);
    expect(needsCost({})).toBe(false);
  });

  it('matchesStockFilter: nocost menyaring modal Rp 0, saringan lain tetap keadaan stok', () => {
    const lcd = item('LCD iPhone 12', 2, 1, { costPrice: 0 });
    const habis = item('Baterai A1964', 0, 1, { costPrice: 100_000 });
    expect(matchesStockFilter(lcd, 'nocost')).toBe(true);
    expect(matchesStockFilter(habis, 'nocost')).toBe(false);
    expect(matchesStockFilter(habis, 'out')).toBe(true);
    expect(matchesStockFilter(lcd, 'out')).toBe(false);
    expect(matchesStockFilter(lcd, 'all')).toBe(true);
  });

  it('filterCatalog nocost: hanya barang bermodal Rp 0 (14 barang, 6 kosong -> 6 kartu)', () => {
    const rows = [
      ...['LCD iPhone 12', 'Baterai A1964', 'Kabel flexi power Oppo', 'Konektor charger', 'Speaker A52', 'Kamera depan'].map((n) =>
        item(n, 3, 1, { costPrice: 0 }),
      ),
      ...Array.from({ length: 8 }, (_, i) => item(`Barang ${i + 1}`, 3, 1, { costPrice: 50_000 })),
    ];
    const out = filterCatalog(rows, { stock: 'nocost', query: '' });
    expect(out).toHaveLength(6);
    expect(out.every((r) => r.costPrice === 0)).toBe(true);
    // Saringan dan kata kunci bersama: modal kosong yang namanya memuat "lcd".
    expect(filterCatalog(rows, { stock: 'nocost', query: 'lcd' }).map((r) => r.name)).toEqual(['LCD iPhone 12']);
  });

  it('nocost diterima sebagai ?stock= (tautan kartu Laporan, L-106); nilai lain tetap Semua', () => {
    expect(parseStockFilter('nocost')).toBe('nocost');
    expect(parseStockFilter('NOCOST')).toBe('all');
  });
});
