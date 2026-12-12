import { describe, expect, it } from 'vitest';
import {
  DAMAGE_TYPES_MAX,
  DEFAULT_BRAND_REQUIRED,
  brandSuggestions,
  canonicalBrand,
  cleanDamageTypes,
  composeDevice,
  damageChoices,
  isBrandRequired,
  knownBrands,
  modelOf,
  toggleDamageType,
} from './deviceBrand';

/** Merek, model, dan jenis kerusakan saat unit diterima (PRD F-01.13, L-99). */
describe('merek wajib per jenis perangkat', () => {
  it('nilai awal: Laptop/PC dan HP/Tablet wajib, Printer dan Elektronik tidak', () => {
    expect(isBrandRequired('Laptop/PC')).toBe(true);
    expect(isBrandRequired('HP/Tablet')).toBe(true);
    expect(isBrandRequired('Printer')).toBe(false);
    expect(isBrandRequired('Elektronik')).toBe(false);
    // Nama bawaan toko baru (wizard) juga dikenal.
    expect(isBrandRequired('HP')).toBe(true);
    expect(isBrandRequired('Elektronik rumah tangga')).toBe(false);
  });

  it('tanpa jenis (form belum memilih) tidak mewajibkan apa pun', () => {
    expect(isBrandRequired('')).toBe(false);
    expect(isBrandRequired('   ')).toBe(false);
  });

  it('huruf besar/kecil dan spasi di tepi tidak membedakan jenis', () => {
    expect(isBrandRequired(' laptop/pc ')).toBe(true);
    expect(isBrandRequired('PRINTER', ['printer'])).toBe(true);
  });

  it('daftar tersimpan menggantikan nilai awal, termasuk daftar kosong', () => {
    expect(isBrandRequired('Laptop/PC', ['Printer'])).toBe(false);
    expect(isBrandRequired('Printer', ['Printer'])).toBe(true);
    expect(isBrandRequired('Laptop/PC', [])).toBe(false);
    // Nilai bukan daftar (jsonb ditulis tangan) jatuh ke nilai awal, bukan melempar.
    expect(isBrandRequired('Laptop/PC', 'Laptop/PC' as unknown as string[])).toBe(true);
    expect(isBrandRequired('Laptop/PC', null)).toBe(true);
  });

  it('nilai awal memuat tepat tiga ejaan yang dipakai Nuara', () => {
    expect([...DEFAULT_BRAND_REQUIRED].sort()).toEqual(['HP', 'HP/Tablet', 'Laptop/PC']);
  });
});

describe('tulisan perangkat satu baris', () => {
  it('Merek + Model menjadi satu tulisan', () => {
    expect(composeDevice('Samsung', 'Galaxy A52')).toBe('Samsung Galaxy A52');
    expect(composeDevice('  Asus  ', ' ROG   G14 ')).toBe('Asus ROG G14');
  });

  it('tanpa merek atau tanpa model, yang ada dipakai apa adanya', () => {
    expect(composeDevice('', 'Epson L3110')).toBe('Epson L3110');
    expect(composeDevice('Epson', '')).toBe('Epson');
    expect(composeDevice('', '')).toBe('');
  });

  it('Model yang sudah diawali merek tidak menggandakannya, ejaan merek dari isian Merek', () => {
    expect(composeDevice('Samsung', 'Samsung Galaxy A52')).toBe('Samsung Galaxy A52');
    expect(composeDevice('Samsung', 'samsung galaxy a52')).toBe('Samsung galaxy a52');
    expect(composeDevice('Samsung', 'SAMSUNG')).toBe('Samsung');
  });

  it('awalan harus kata utuh: "Mi" tidak memakan "Mix", "Asus" tidak memakan "Asustor"', () => {
    expect(composeDevice('Mi', 'Mix 4')).toBe('Mi Mix 4');
    expect(composeDevice('Asus', 'Asustor NAS')).toBe('Asus Asustor NAS');
  });

  it('modelOf membalik composeDevice untuk form ubah tiket', () => {
    const pasangan: [string, string][] = [
      ['Samsung', 'Galaxy A52'],
      ['Asus', 'ROG G14'],
      ['Mi', 'Mix 4'],
    ];
    for (const [brand, model] of pasangan) {
      expect(modelOf(composeDevice(brand, model), brand)).toBe(model);
    }
  });

  it('tiket lama tanpa merek: Model berisi tulisan lama utuh, dan menyimpannya tidak mengubah tulisan', () => {
    expect(modelOf('HP Samsung A54', '')).toBe('HP Samsung A54');
    expect(composeDevice('', modelOf('HP Samsung A54', ''))).toBe('HP Samsung A54');
  });

  it('merek diisi belakangan pada tiket lama: tulisan lama yang sudah diawali merek tidak menggandakan', () => {
    const lama = 'Samsung Galaxy A52';
    expect(composeDevice('Samsung', modelOf(lama, ''))).toBe(lama);
  });

  it('tulisan perangkat yang persis sama dengan merek tetap bisa dibuka', () => {
    expect(modelOf('Samsung', 'Samsung')).toBe('Samsung');
  });
});

describe('ejaan merek', () => {
  const known = ['Samsung', 'Xiaomi', 'ASUS'];

  it('memakai ejaan yang sudah ada di tiket lain, tanpa peka huruf besar/kecil', () => {
    expect(canonicalBrand('samsung', known)).toBe('Samsung');
    expect(canonicalBrand('  asus ', known)).toBe('ASUS');
    expect(canonicalBrand('XIAOMI', known)).toBe('Xiaomi');
  });

  it('merek baru dipakai apa adanya, spasi dirapikan dan dipangkas ke 60 huruf', () => {
    expect(canonicalBrand('  Oppo   Reno ', known)).toBe('Oppo Reno');
    expect(canonicalBrand('a'.repeat(80), known)).toHaveLength(60);
    expect(canonicalBrand('   ', known)).toBe('');
  });
});

describe('saran merek dari tiket sebelumnya', () => {
  const tiket = [
    { brand: 'Samsung', category: 'HP/Tablet' },
    { brand: 'Samsung', category: 'HP/Tablet' },
    { brand: 'samsung', category: 'HP/Tablet' },
    { brand: 'Xiaomi', category: 'HP/Tablet' },
    { brand: 'Asus', category: 'Laptop/PC' },
    { brand: 'Asus', category: 'Laptop/PC' },
    { brand: 'Asus', category: 'Laptop/PC' },
    { brand: 'Lenovo', category: 'Laptop/PC' },
    { brand: '', category: 'Printer' },
    { category: 'Printer' },
  ];

  it('jenis yang sedang dipilih didahulukan, lalu yang paling sering dipakai', () => {
    expect(brandSuggestions(tiket, 'HP/Tablet', '')).toEqual(['Samsung', 'Xiaomi', 'Asus', 'Lenovo']);
    expect(brandSuggestions(tiket, 'Laptop/PC', '')).toEqual(['Asus', 'Lenovo', 'Samsung', 'Xiaomi']);
  });

  it('satu merek satu ejaan: yang paling sering muncul menang', () => {
    expect(brandSuggestions(tiket, 'HP/Tablet', '')).toContain('Samsung');
    expect(brandSuggestions(tiket, 'HP/Tablet', '')).not.toContain('samsung');
  });

  it('menyempit mengikuti ketikan, tanpa peka huruf besar/kecil', () => {
    expect(brandSuggestions(tiket, 'HP/Tablet', 'sam')).toEqual(['Samsung']);
    expect(brandSuggestions(tiket, 'HP/Tablet', 'EN')).toEqual(['Lenovo']);
    expect(brandSuggestions(tiket, 'HP/Tablet', 'zzz')).toEqual([]);
  });

  it('merek yang persis sama dengan ketikan tidak ditawarkan lagi', () => {
    expect(brandSuggestions(tiket, 'HP/Tablet', 'Samsung')).toEqual([]);
    // Ejaan lain tetap ditawarkan supaya bisa dibetulkan dengan satu ketukan.
    expect(brandSuggestions(tiket, 'HP/Tablet', 'samsung')).toEqual(['Samsung']);
  });

  it('dibatasi jumlahnya; tiket tanpa merek diabaikan', () => {
    const banyak = Array.from({ length: 20 }, (_, i) => ({ brand: `Merek${i}`, category: 'HP/Tablet' }));
    expect(brandSuggestions(banyak, 'HP/Tablet', '')).toHaveLength(6);
    expect(brandSuggestions(banyak, 'HP/Tablet', '', 3)).toHaveLength(3);
    expect(brandSuggestions([{ brand: '', category: 'x' }, { category: 'x' }], 'x', '')).toEqual([]);
  });

  it('knownBrands memberi semua ejaan baku (bahan canonicalBrand)', () => {
    expect(knownBrands(tiket).sort()).toEqual(['Asus', 'Lenovo', 'Samsung', 'Xiaomi']);
    expect(canonicalBrand('samsung', knownBrands(tiket))).toBe('Samsung');
  });
});

describe('jenis kerusakan', () => {
  const LCD = 'LCD/layar rusak';
  const KEY = 'Keyboard rusak';
  const BAT = 'Baterai drop';

  it('memilih menandai jenisnya dan menambahkan teks ke Keluhan', () => {
    const a = toggleDamageType([], '', LCD);
    expect(a).toEqual({ damageTypes: [LCD], complaint: LCD });
    const b = toggleDamageType(a.damageTypes, a.complaint, KEY);
    expect(b).toEqual({ damageTypes: [LCD, KEY], complaint: `${LCD}, ${KEY}` });
  });

  it('keluhan yang sudah diketik staf dipertahankan, teks jenis ditambahkan di belakangnya', () => {
    expect(toggleDamageType([], 'Jatuh dari meja', LCD)).toEqual({
      damageTypes: [LCD],
      complaint: `Jatuh dari meja, ${LCD}`,
    });
  });

  it('teks yang sudah ada di Keluhan tidak digandakan', () => {
    expect(toggleDamageType([], `${KEY}, ${LCD}`, LCD).complaint).toBe(`${KEY}, ${LCD}`);
    expect(toggleDamageType([], LCD, LCD).complaint).toBe(LCD);
  });

  it('melepas menghapus tanda dan teksnya dari awal, tengah, atau akhir Keluhan', () => {
    const awal = toggleDamageType([LCD, KEY, BAT], `${LCD}, ${KEY}, ${BAT}`, LCD);
    expect(awal).toEqual({ damageTypes: [KEY, BAT], complaint: `${KEY}, ${BAT}` });
    const tengah = toggleDamageType([LCD, KEY, BAT], `${LCD}, ${KEY}, ${BAT}`, KEY);
    expect(tengah).toEqual({ damageTypes: [LCD, BAT], complaint: `${LCD}, ${BAT}` });
    const akhir = toggleDamageType([LCD, KEY, BAT], `${LCD}, ${KEY}, ${BAT}`, BAT);
    expect(akhir).toEqual({ damageTypes: [LCD, KEY], complaint: `${LCD}, ${KEY}` });
    expect(toggleDamageType([LCD], LCD, LCD)).toEqual({ damageTypes: [], complaint: '' });
  });

  it('teks yang sudah disunting staf dibiarkan; hanya tandanya yang lepas', () => {
    expect(toggleDamageType([LCD], 'LCD/layar rusak parah, kena air', LCD)).toEqual({
      damageTypes: [],
      complaint: 'LCD/layar rusak parah, kena air',
    });
  });

  it('teks pilihan yang memuat koma tidak dipecah', () => {
    const koma = 'Mati total, tidak mengisi daya';
    const a = toggleDamageType([], '', koma);
    const b = toggleDamageType(a.damageTypes, a.complaint, KEY);
    expect(toggleDamageType(b.damageTypes, b.complaint, koma)).toEqual({ damageTypes: [KEY], complaint: KEY });
    expect(toggleDamageType(b.damageTypes, b.complaint, KEY)).toEqual({ damageTypes: [koma], complaint: koma });
  });

  it('jumlah pilihan dibatasi (sama dengan batas basis data)', () => {
    const penuh = Array.from({ length: DAMAGE_TYPES_MAX }, (_, i) => `Jenis ${i}`);
    const hasil = toggleDamageType(penuh, 'x', 'Satu lagi');
    expect(hasil.damageTypes).toEqual(penuh);
    expect(hasil.complaint).toBe('x');
    // Melepas tetap bisa saat penuh.
    expect(toggleDamageType(penuh, 'Jenis 0', 'Jenis 0').damageTypes).toHaveLength(DAMAGE_TYPES_MAX - 1);
  });

  it('pilihan yang tampil: daftar jenis perangkat, lalu yang terpilih tetapi tak ada di daftar', () => {
    expect(damageChoices([LCD, KEY], [KEY, BAT])).toEqual([LCD, KEY, BAT]);
    expect(damageChoices([], [BAT])).toEqual([BAT]);
    expect(damageChoices([LCD], [])).toEqual([LCD]);
  });

  it('cleanDamageTypes: teks tak kosong, tanpa kembar, dipangkas, dibatasi, bukan teks dibuang', () => {
    expect(cleanDamageTypes([' LCD  rusak ', 'LCD rusak', '', '  ', 'Baterai'])).toEqual(['LCD rusak', 'Baterai']);
    expect(cleanDamageTypes([7, null, 'A'] as unknown as string[])).toEqual(['A']);
    expect(cleanDamageTypes(undefined)).toEqual([]);
    expect(cleanDamageTypes(null)).toEqual([]);
    expect(cleanDamageTypes(['x'.repeat(200)])[0]).toHaveLength(80);
    expect(cleanDamageTypes(Array.from({ length: 30 }, (_, i) => `J${i}`))).toHaveLength(DAMAGE_TYPES_MAX);
  });
});
