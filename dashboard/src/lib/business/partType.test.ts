import { describe, expect, it } from 'vitest';
import { PART_TYPE_MAX, canonicalPartType, knownPartTypes, partTypeSuggestions } from './partType';

/**
 * L-102 (P49): jenis part pada pembelian luar. Contoh Pemilik: Admin Sari mencatat "Beli LCD Samsung A52"
 * berjenis LCD; "lcd" dan "LCD " harus jatuh ke satu ejaan.
 */
const luar = (partType?: string) => ({ kind: 'manual', ...(partType !== undefined ? { partType } : {}) });
const stok = () => ({ kind: 'inventory', partType: 'LCD' });
const svc = (...lines: { kind?: string; partType?: string }[]) => ({ spareparts: lines });

describe('canonicalPartType', () => {
  it('memakai ejaan yang sudah ada, tanpa peka huruf besar/kecil', () => {
    expect(canonicalPartType('lcd', ['LCD', 'Baterai'])).toBe('LCD');
    expect(canonicalPartType('  baterai  ', ['LCD', 'Baterai'])).toBe('Baterai');
  });

  it('jenis baru dipakai apa adanya, spasi dirapikan, paling banyak 60 huruf', () => {
    expect(canonicalPartType('  kabel   flexi ', ['LCD'])).toBe('kabel flexi');
    expect(canonicalPartType('x'.repeat(80), [])).toHaveLength(PART_TYPE_MAX);
    expect(canonicalPartType('   ', ['LCD'])).toBe('');
  });
});

describe('partTypeSuggestions', () => {
  it('urut paling sering dipakai di pembelian luar, lalu paling banyak barangnya di Stok', () => {
    const services = [svc(luar('LCD'), luar('LCD'), luar('Baterai')), svc(luar('Charger'))];
    const stock = ['Baterai', 'Baterai', 'RAM', 'RAM', 'RAM', 'Charger'];
    // LCD 2x, lalu Baterai/Charger 1x (Baterai punya 2 barang, Charger 1), RAM tak pernah dibeli luar.
    expect(partTypeSuggestions(services, stock, '')).toEqual(['LCD', 'Baterai', 'Charger', 'RAM']);
  });

  it('satu jenis, satu ejaan: yang terbanyak menang', () => {
    const services = [svc(luar('lcd'), luar('LCD'), luar('LCD ')), svc(luar('  Lcd'))];
    expect(partTypeSuggestions(services, [], '')).toEqual(['LCD']);
  });

  it('menyempit mengikuti ketikan; yang sudah persis seperti isian tidak ditawarkan lagi', () => {
    const services = [svc(luar('LCD'), luar('Baterai'), luar('Layar sentuh'))];
    expect(partTypeSuggestions(services, [], 'la')).toEqual(['Layar sentuh']);
    // Sama-sama 1x: urut abjad ("La" mendahului "LC").
    expect(partTypeSuggestions(services, [], 'l')).toEqual(['Layar sentuh', 'LCD']);
    expect(partTypeSuggestions(services, [], 'LCD')).toEqual([]);
  });

  it('hanya baris pembelian luar yang menyumbang; baris stok dan baris tanpa jenis diabaikan', () => {
    const services = [svc(stok(), luar(), luar('   '), luar('Kabel'))];
    expect(partTypeSuggestions(services, [], '')).toEqual(['Kabel']);
  });

  it('kategori Stok yang kosong tidak jadi saran; batas jumlah dihormati', () => {
    expect(partTypeSuggestions([], ['', '  ', 'RAM'], '')).toEqual(['RAM']);
    const many = Array.from({ length: 10 }, (_, i) => `J${i}`);
    expect(partTypeSuggestions([], many, '', 3)).toHaveLength(3);
  });
});

describe('knownPartTypes', () => {
  it('memuat semua ejaan baku, tanpa batas jumlah', () => {
    const many = Array.from({ length: 12 }, (_, i) => `Jenis ${i}`);
    expect(knownPartTypes([svc(luar('LCD'))], many)).toHaveLength(13);
    expect(knownPartTypes([svc(luar('LCD'))], many)).toContain('LCD');
  });
});
