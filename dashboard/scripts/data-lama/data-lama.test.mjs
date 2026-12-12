/**
 * Tes alat data lama (L-104), offline dengan data tiruan; uji ke PostgreSQL ada di jalankan-data-lama.sh.
 * Selain perilaku ada penjaga kembaran: salinan daftar keluhan dan batas panjang harus sama dengan aplikasi.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BRAND_MAX as APP_BRAND_MAX, DAMAGE_TYPE_MAX as APP_DAMAGE_TYPE_MAX, DAMAGE_TYPES_MAX as APP_DAMAGE_TYPES_MAX } from '@/lib/business/deviceBrand';
import { DEFAULT_COMPLAINTS_BY_CATEGORY, resolveComplaints } from '@/lib/business/complaints';
import { PART_TYPE_MAX as APP_PART_TYPE_MAX } from '@/lib/business/partType';
import { bacaCsv, bukaSel, netralkanSel, tulisCsv } from './csv.mjs';
import { ATURAN_KERUSAKAN, ATURAN_PART, KELUHAN_BAWAAN, MEREK } from './kamus.mjs';
import {
  keluargaPerangkat,
  keluhanKategori,
  normal,
  petaEjaan,
  usulJenisKerusakan,
  usulJenisPart,
  usulMerek,
} from './pemetaan.mjs';
import { periksaBackup } from './backup.mjs';
import { DIBACA_BARANG, DIBACA_TIKET, bacaTabel } from './tabel.mjs';
import { BRAND_MAX, DAMAGE_TYPE_MAX, DAMAGE_TYPES_MAX, PART_TYPE_MAX, bangunSql, lit } from './sql.mjs';
import { CATATAN_LAMA, bangunUsulan, perluAlasanRp0, ringkasan } from './usulan.mjs';

// Vitest dijalankan dari dashboard/ (jsdom tidak memberi import.meta.url berskema file).
const ALAT = join(process.cwd(), 'scripts', 'data-lama');

describe('csv', () => {
  const kolom = ['id', 'teks'];

  it('menulis titik koma dengan BOM dan CRLF, dan membacanya kembali utuh', () => {
    const baris = [
      { id: '1', teks: 'biasa' },
      { id: '2', teks: 'ada; titik koma, koma dan "kutip"' },
      { id: '3', teks: 'dua\nbaris' },
    ];
    const csv = tulisCsv(kolom, baris);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(bacaCsv(csv)).toEqual({ kolom, baris });
  });

  it('membaca CSV berpemisah koma tanpa BOM (hasil simpan Google Sheets)', () => {
    const { baris } = bacaCsv('id,teks\n1,"a, b"\n2,c\n');
    expect(baris).toEqual([
      { id: '1', teks: 'a, b' },
      { id: '2', teks: 'c' },
    ]);
  });

  it('menetralkan sel berawalan rumus saat menulis dan membukanya saat membaca', () => {
    for (const v of ['=1+1', '+62812', '-5', '@sum']) {
      expect(netralkanSel(v)).toBe(`'${v}`);
      expect(bukaSel(netralkanSel(v))).toBe(v);
    }
    expect(netralkanSel('biasa')).toBe('biasa');
    expect(bacaCsv(tulisCsv(kolom, [{ id: '1', teks: '=HYPERLINK("x")' }])).baris[0].teks).toBe('=HYPERLINK("x")');
  });

  it('melewati baris kosong, menolak kutip yang tak ditutup', () => {
    expect(bacaCsv('id;teks\n\n1;a\n;\n').baris).toEqual([{ id: '1', teks: 'a' }]);
    expect(bacaCsv('').baris).toEqual([]);
    expect(() => bacaCsv('id;teks\n1;"rusak\n')).toThrow(/kutip/);
  });
});

describe('pemetaan: keluarga dan merek', () => {
  it('mengenali kategori produksi dan bawaan', () => {
    const peta = {
      'Laptop/PC': 'laptop',
      'HP/Tablet': 'hp',
      'HP / Smartphone': 'hp',
      HP: 'hp',
      Printer: 'printer',
      Elektronik: 'rt',
      'Elektronik rumah tangga': 'rt',
      Konsol: null,
      '': null,
    };
    for (const [kategori, harapan] of Object.entries(peta)) expect(keluargaPerangkat(kategori), kategori).toBe(harapan);
  });

  const merek = (kategori, device, complaint = '', opsi) => usulMerek({ kategori, device, complaint }, opsi);

  it('yakin bila tepat satu merek tersebut', () => {
    expect(merek('HP/Tablet', 'Samsung Galaxy A52')).toEqual({ nilai: 'Samsung', keyakinan: 'yakin', kandidat: [] });
    expect(merek('HP/Tablet', 'iPhone 11').nilai).toBe('Apple');
    expect(merek('HP/Tablet', 'iphone11').nilai).toBe('Apple');
    expect(merek('HP/Tablet', 'Redmi Note 10').nilai).toBe('Xiaomi');
    expect(merek('Laptop/PC', 'Asus Vivobook X441').nilai).toBe('Asus');
    expect(merek('Laptop/PC', 'Lenovo ThinkPad T14').nilai).toBe('Lenovo');
    expect(merek('Elektronik', 'TV LG 43 inch').nilai).toBe('LG');
    expect(merek('Printer', 'Epson L3110').nilai).toBe('Epson');
  });

  it('"HP" = handphone di kategori ponsel, tetapi merek di laptop dan printer', () => {
    expect(merek('HP/Tablet', 'HP Samsung J2').nilai).toBe('Samsung');
    expect(merek('HP/Tablet', 'HP butut', 'mati').keyakinan).toBe('kosong');
    expect(merek('Laptop/PC', 'Laptop HP Pavilion 14').nilai).toBe('HP');
    expect(merek('Printer', 'HP DeskJet 2135').nilai).toBe('HP');
  });

  it('dua merek berbeda, kategori kustom, atau petunjuk lemah = ragu dan nilainya KOSONG', () => {
    const dua = merek('Laptop/PC', 'Asus ke Lenovo');
    expect([dua.nilai, dua.keyakinan, [...dua.kandidat].sort()]).toEqual(['', 'ragu', ['Asus', 'Lenovo']]);
    expect(merek('Konsol', 'Samsung X')).toEqual({ nilai: '', keyakinan: 'ragu', kandidat: ['Samsung'] });
    expect(merek('Printer', 'L3110')).toEqual({ nilai: '', keyakinan: 'ragu', kandidat: ['Epson'] });
    expect(merek('Printer', 'Canon L3110').nilai).toBe('');
    expect([...merek('Printer', 'Canon L3110').kandidat].sort()).toEqual(['Canon', 'Epson']);
  });

  it('merek yang hanya tersebut di keluhan = ragu; tanpa petunjuk = kosong', () => {
    expect(merek('Laptop/PC', 'Laptop', 'ASUS keyboard rusak')).toEqual({ nilai: '', keyakinan: 'ragu', kandidat: ['Asus'] });
    expect(merek('Laptop/PC', 'Rakitan PC')).toEqual({ nilai: '', keyakinan: 'kosong', kandidat: [] });
  });

  it('memakai ejaan yang sudah ada di tiket lain', () => {
    const ejaan = petaEjaan(['samsung', 'samsung', 'SAMSUNG']);
    expect(merek('HP/Tablet', 'Samsung A12', '', { ejaan }).nilai).toBe('samsung');
  });

  it('seri ejaan dimenangkan yang berhuruf kapital', () => {
    expect(petaEjaan(['asus', 'Asus']).get('asus')).toBe('Asus');
    expect(petaEjaan(['  Asus ', '', null]).get('asus')).toBe('Asus');
  });
});

describe('pemetaan: jenis kerusakan', () => {
  const chipsLaptop = keluhanKategori('Laptop/PC', undefined, []);
  const chipsHp = keluhanKategori('HP', undefined, []);
  const chipsRt = keluhanKategori('Elektronik rumah tangga', undefined, []);
  const jenis = (chips, device, complaint) => usulJenisKerusakan({ device, complaint }, { chips });

  it('potongan keluhan yang sama dengan teks chip = yakin (tanpa peka huruf)', () => {
    expect(jenis(chipsLaptop, 'Asus', 'keyboard rusak, BATERAI DROP').nilai).toEqual(['Keyboard rusak', 'Baterai drop']);
  });

  it('satu contoh kalimat nyata per chip bawaan terbaca yakin', () => {
    const contoh = [
      [chipsLaptop, 'Acer', 'laptop mati total gak bisa nyala', 'Mati total atau black screen'],
      [chipsLaptop, 'Asus', 'ganti motherboard', 'Motherboard atau IC bermasalah'],
      [chipsLaptop, 'Dell', 'layar bergaris', 'LCD/layar rusak'],
      [chipsLaptop, 'Dell', 'keyboard error', 'Keyboard rusak'],
      [chipsLaptop, 'Lenovo', 'ganti baterai', 'Baterai drop'],
      [chipsLaptop, 'Lenovo', 'tambah RAM 8GB', 'Upgrade SSD atau RAM'],
      [chipsLaptop, 'HP', 'servis rutin dan ganti thermal paste', 'Bersihkan debu dan ganti thermal paste'],
      [chipsHp, 'Samsung A52', 'lcd pecah', 'LCD/touchscreen pecah atau blank'],
      [chipsHp, 'Samsung A52', 'baterai kembung', 'Baterai boros atau kembung'],
      [chipsHp, 'Samsung A52', 'gak bisa ngecas', 'Port charger tidak masuk'],
      [chipsHp, 'Samsung A52', 'hang logo', 'Bootloop atau restart sendiri'],
      [chipsRt, 'TV LG 43', 'mati total', 'TV mati total'],
      [chipsRt, 'TV LG 43', 'ada suara tapi tidak ada gambar', 'TV ada suara tapi tidak ada gambar'],
      [chipsRt, 'TV LG 43', 'layar bergaris', 'TV layar bergaris'],
      [chipsRt, 'Mesin cuci Sharp', 'tidak mau berputar', 'Mesin cuci bermasalah (modul/kelistrikan)'],
      [chipsRt, 'Kulkas 2 pintu', 'tidak dingin', 'Kulkas bermasalah (modul/kelistrikan)'],
    ];
    expect(contoh).toHaveLength(Object.values(KELUHAN_BAWAAN).flat().length);
    for (const [chips, device, keluhan, chip] of contoh) {
      const hasil = jenis(chips, device, keluhan);
      expect(hasil.nilai, `${device}: ${keluhan}`).toContain(chip);
      expect(hasil.keyakinan).toBe('yakin');
    }
  });

  it('petunjuk lemah hanya menjadi kandidat; nilainya kosong', () => {
    expect(jenis(chipsLaptop, 'Acer', 'lemot, panas')).toEqual({
      nilai: [],
      keyakinan: 'ragu',
      kandidat: ['Upgrade SSD atau RAM', 'Bersihkan debu dan ganti thermal paste'],
    });
    expect(jenis(chipsRt, 'Kulkas 2 pintu', 'berisik')).toEqual({ nilai: [], keyakinan: 'kosong', kandidat: [] });
  });

  it('aturan TV hanya berlaku bila perangkatnya TV', () => {
    expect(jenis(chipsRt, 'Kipas angin', 'mati total').nilai).toEqual([]);
    expect(jenis(chipsRt, 'TV Sharp', 'mati total').nilai).toEqual(['TV mati total']);
  });

  it('hanya menawarkan chip yang ada di daftar jenis perangkatnya', () => {
    expect(jenis(['Kertas macet', 'Tinta tidak keluar'], 'Epson L3110', 'keyboard rusak').keyakinan).toBe('kosong');
    expect(jenis([], 'Asus', 'keyboard rusak').keyakinan).toBe('kosong');
  });

  it('chip kustom: potongan sama = yakin, semua kata bermakna ada = ragu, selain itu kosong', () => {
    const chips = ['Kertas macet', 'Tinta tidak keluar'];
    expect(jenis(chips, 'Canon', 'Tinta tidak keluar').nilai).toEqual(['Tinta tidak keluar']);
    expect(jenis(chips, 'Canon', 'kertas macet terus').kandidat).toEqual(['Kertas macet']);
    expect(jenis(chips, 'Canon', 'kertas macet terus').nilai).toEqual([]);
    expect(jenis(chips, 'Canon', 'tidak mau narik kertas').keyakinan).toBe('kosong');
  });
});

describe('pemetaan: jenis part', () => {
  const part = (name, opsi) => usulJenisPart({ name }, opsi);

  it('satu jenis yang jelas = yakin', () => {
    expect(part('LCD Samsung A52 incell')).toEqual({ nilai: 'LCD', keyakinan: 'yakin', kandidat: [] });
    expect(part('Baterai A12').nilai).toBe('Baterai');
    expect(part('Kabel flexi power').nilai).toBe('Kabel flexi');
    expect(part('Keyboard Asus X441').nilai).toBe('Keyboard');
    expect(part('SSD 256GB').nilai).toBe('SSD');
  });

  it('"LCD touchscreen" cukup LCD, "port charger" bukan "charger"', () => {
    expect(part('LCD touchscreen fullset A12').nilai).toBe('LCD');
    expect(part('Port charger iPhone 7').nilai).toBe('Port charger');
    expect(part('Charger ASUS 19V').nilai).toBe('Charger');
  });

  it('dua jenis berbeda = ragu dengan keduanya sebagai kandidat', () => {
    expect(part('Baterai dan LCD')).toEqual({ nilai: '', keyakinan: 'ragu', kandidat: ['LCD', 'Baterai'] });
  });

  it('tanpa kata kunci: kandidat dari kategori barang di Stok bila namanya sama, selain itu kosong', () => {
    const kategoriStok = new Map([[normal('Modul TV 32'), 'Modul TV']]);
    expect(part('Biaya jasa luar')).toEqual({ nilai: '', keyakinan: 'kosong', kandidat: [] });
    expect(part('Soket').keyakinan).toBe('ragu');
    expect(part('Modul TV 32 ori', { kategoriStok }).nilai).toBe('Modul');
    expect(part('Papan TV', { kategoriStok: new Map([[normal('Papan TV'), 'Mainan']]) })).toEqual({
      nilai: '',
      keyakinan: 'ragu',
      kandidat: ['Mainan'],
    });
  });

  it('memakai ejaan yang sudah dipakai', () => {
    expect(part('Lcd A12', { ejaan: petaEjaan(['Lcd', 'Lcd']) }).nilai).toBe('Lcd');
  });
});

describe('kembaran dengan aplikasi', () => {
  it('KELUHAN_BAWAAN sama persis dengan DEFAULT_COMPLAINTS_BY_CATEGORY', () => {
    expect(KELUHAN_BAWAAN).toEqual(DEFAULT_COMPLAINTS_BY_CATEGORY);
  });

  it('tiap chip bawaan punya aturan, dan tidak ada aturan yatim', () => {
    const chips = Object.values(DEFAULT_COMPLAINTS_BY_CATEGORY).flat();
    for (const chip of chips) expect(ATURAN_KERUSAKAN[chip], chip).toBeDefined();
    expect(Object.keys(ATURAN_KERUSAKAN).sort()).toEqual([...chips].sort());
  });

  it('keluhanKategori meniru resolveComplaints', () => {
    const tersimpan = { 'HP/Tablet': ['A', ' ', 'B'], Kosong: [] };
    const umum = ['Umum 1', '', 'Umum 2'];
    for (const kategori of ['Laptop/PC', 'HP', 'Elektronik rumah tangga', 'HP/Tablet', 'Kosong', 'Printer', '']) {
      expect(keluhanKategori(kategori, tersimpan, umum), kategori).toEqual(resolveComplaints(kategori, tersimpan, umum));
    }
    expect(keluhanKategori('Laptop/PC', undefined, undefined)).toEqual(resolveComplaints('Laptop/PC', undefined, []));
  });

  it('batas panjang sama dengan aplikasi', () => {
    expect([BRAND_MAX, DAMAGE_TYPE_MAX, DAMAGE_TYPES_MAX, PART_TYPE_MAX]).toEqual([
      APP_BRAND_MAX,
      APP_DAMAGE_TYPE_MAX,
      APP_DAMAGE_TYPES_MAX,
      APP_PART_TYPE_MAX,
    ]);
  });

  it('kamus tertulis dalam bentuk normal dan muat di kolomnya', () => {
    const nama = new Set();
    for (const m of MEREK) {
      expect(nama.has(m.nama), `merek ganda ${m.nama}`).toBe(false);
      nama.add(m.nama);
      expect(m.nama.length).toBeLessThanOrEqual(APP_BRAND_MAX);
      for (const k of m.kata) expect(normal(k), `${m.nama}: ${k}`).toBe(k);
    }
    const jenis = ATURAN_PART.map((r) => r.jenis);
    expect(new Set(jenis).size).toBe(jenis.length);
    for (const j of jenis) expect(j.length).toBeLessThanOrEqual(APP_PART_TYPE_MAX);
    for (const chip of Object.keys(ATURAN_KERUSAKAN)) expect(chip.length).toBeLessThanOrEqual(APP_DAMAGE_TYPE_MAX);
  });
});

// ---------------------------------------------------------------- usulan dan SQL

const id = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sparepart = (nama, ekstra = {}) => ({ itemId: null, name: nama, qty: 1, costPrice: 50000, sellPrice: 0, deducted: true, kind: 'manual', expenseId: null, ...ekstra });

/** Backup tiruan sekecil mungkin yang memuat semua kasus; nama dan nomor pelanggan sengaja ikut. */
function backupTiruan() {
  const dasar = { customerName: 'Rahasia Pelanggan', customerPhone: '081200000000', brand: '', damageTypes: [], spareparts: [], history: [], warrantyClaimOf: null, deletedAt: null, finalCost: 0, createdAt: '2026-11-20T03:00:00Z' };
  return {
    app: 'fixmaster',
    version: 1,
    exportedAt: '2026-12-12T01:00:00.000Z',
    orgId: id(900),
    organization: { id: id(900), name: 'Nuara', settings: { complaintTemplatesByCategory: { Printer: ['Kertas macet', 'Tinta tidak keluar'] } } },
    collections: {
      services: [
        { ...dasar, id: id(1), serviceNo: 'NS-1', category: 'Laptop/PC', device: 'Asus Vivobook', complaint: 'Keyboard rusak, Baterai drop', status: 'lunas', finalCost: 300000, spareparts: [sparepart('Keyboard Asus', { expenseId: id(501) })] },
        { ...dasar, id: id(2), serviceNo: 'NS-2', category: 'HP', device: 'Samsung A52', complaint: 'lcd pecah', status: 'selesai', spareparts: [{ itemId: id(700), name: 'Casing', qty: 1, costPrice: 0, sellPrice: 1, deducted: true, kind: 'inventory' }, sparepart("LCD Pak Dodi's", { expenseId: id(502) })] },
        { ...dasar, id: id(3), serviceNo: 'NS-3', category: 'Printer', device: 'Canon Pixma', complaint: 'Tinta tidak keluar', status: 'diterima' },
        { ...dasar, id: id(4), serviceNo: 'NS-4', category: 'Laptop/PC', device: 'Laptop', complaint: 'lemot', status: 'diterima' },
        { ...dasar, id: id(5), serviceNo: 'NS-5', category: 'HP', device: 'Samsung A12', complaint: 'baterai', status: 'lunas', finalCost: 100000, brand: 'Samsung', damageTypes: ['Baterai boros atau kembung'], spareparts: [sparepart('Baterai A12', { partType: 'Baterai' })] },
        { ...dasar, id: id(6), serviceNo: 'NS-6', category: 'Laptop/PC', device: 'Acer', complaint: 'ganti baterai', status: 'diterima', deletedAt: '2026-12-01T00:00:00Z' },
        { ...dasar, id: id(7), serviceNo: 'NS-7', category: 'Laptop/PC', device: 'Lenovo', complaint: 'x', status: 'lunas' },
        { ...dasar, id: id(8), serviceNo: 'NS-8', category: 'Laptop/PC', device: 'Lenovo', complaint: 'x', status: 'lunas', warrantyClaimOf: id(1) },
        { ...dasar, id: id(9), serviceNo: 'NS-9', category: 'Laptop/PC', device: 'Lenovo', complaint: 'x', status: 'lunas', history: [{ note: 'Biaya final Rp 0: servis ulang', internal: true, reason: 'servis ulang' }] },
        { ...dasar, id: id(10), serviceNo: 'NS-10', category: 'Laptop/PC', device: 'Lenovo', complaint: 'x', status: 'selesai' },
      ],
      inventory: [
        { id: id(700), name: 'Casing', category: 'Casing', sku: 'CS', stock: 5, minStock: 0, costPrice: 0, sellPrice: 35000, deletedAt: null },
        { id: id(701), name: 'Baterai A52', category: 'Baterai', sku: 'BT', stock: 3, minStock: 2, costPrice: 90000, sellPrice: 150000, deletedAt: null },
        { id: id(702), name: 'Tanpa harga modal', category: 'Kabel', sku: 'KB', stock: 3, minStock: 2, costPrice: 0, sellPrice: 25000, deletedAt: '2026-12-01T00:00:00Z' },
      ],
    },
  };
}

describe('periksaBackup', () => {
  it('menolak berkas yang bukan Backup dengan pesan Indonesia', () => {
    expect(() => periksaBackup(null)).toThrow(/tidak dikenali/);
    expect(() => periksaBackup({ app: 'lain' })).toThrow(/bukan Backup/);
    expect(() => periksaBackup({ app: 'fixmaster' })).toThrow(/Versi/);
    expect(() => periksaBackup({ app: 'fixmaster', version: 1, collections: { services: 'halo' } })).toThrow(/rusak/);
    expect(() => periksaBackup({ app: 'fixmaster', version: 1, collections: { services: [] } })).toThrow(/tidak memuat tiket/);
    expect(periksaBackup(backupTiruan()).app).toBe('fixmaster');
  });
});

describe('bangunUsulan', () => {
  const hasil = bangunUsulan(backupTiruan());
  const tiket = (no) => hasil.barisTiket.find((b) => b.no_tiket === no);

  it('hanya tiket aktif yang masih kekurangan merek atau jenis kerusakan', () => {
    expect(hasil.barisTiket.map((b) => b.no_tiket)).toEqual(['NS-1', 'NS-2', 'NS-3', 'NS-4', 'NS-7', 'NS-8', 'NS-9', 'NS-10']);
    expect(tiket('NS-6')).toBeUndefined();
    expect(tiket('NS-5')).toBeUndefined();
  });

  it('baris yakin sudah terisi di kolom disetujui, baris ragu dikosongkan', () => {
    expect(tiket('NS-1')).toMatchObject({ merek_keyakinan: 'yakin', merek_disetujui: 'Asus', jenis_keyakinan: 'yakin', jenis_disetujui: 'Keyboard rusak | Baterai drop' });
    expect(tiket('NS-2')).toMatchObject({ merek_disetujui: 'Samsung', jenis_disetujui: 'LCD/touchscreen pecah atau blank' });
    expect(tiket('NS-3')).toMatchObject({ merek_disetujui: 'Canon', jenis_disetujui: 'Tinta tidak keluar' });
    expect(tiket('NS-4')).toMatchObject({ merek_keyakinan: 'kosong', merek_disetujui: '', jenis_disetujui: '' });
  });

  it('tanpa nama atau nomor pelanggan di seluruh hasil', () => {
    const semua = JSON.stringify(hasil);
    expect(semua).not.toMatch(/Rahasia Pelanggan|081200000000/);
  });

  it('baris pembelian luar: hanya yang manual dan belum punya jenis, lengkap dengan urutan', () => {
    expect(hasil.barisPart.map((b) => [b.no_tiket, b.urutan, b.nama_part, b.jenis_disetujui])).toEqual([
      ['NS-1', 1, 'Keyboard Asus', 'Keyboard'],
      ['NS-2', 2, "LCD Pak Dodi's", 'LCD'],
    ]);
  });

  it('Lunas Rp 0 tanpa alasan: bukan klaim garansi, bukan yang sudah beralasan, bukan Selesai', () => {
    expect(hasil.barisLunas.map((b) => b.no_tiket)).toEqual(['NS-7']);
    expect(hasil.barisLunas[0].catatan_yang_ditulis).toBe(CATATAN_LAMA);
    const [lunas, garansi, beralasan, selesai] = [7, 8, 9, 10].map((n) => backupTiruan().collections.services[n - 1]);
    expect([lunas, garansi, beralasan, selesai].map(perluAlasanRp0)).toEqual([true, false, false, false]);
  });

  it('daftar barang: modal atau stok minimum kosong, tanpa yang dihapus', () => {
    expect(hasil.barisBarang.map((b) => [b.nama, b.perlu_diisi])).toEqual([['Casing', 'modal dan stok minimum']]);
  });

  it('ringkasan menyebut angka dan langkah berikutnya', () => {
    const teks = ringkasan(backupTiruan(), hasil);
    expect(teks).toContain('Tiket aktif di Backup: 9');
    expect(teks).toContain('Tiket Lunas Rp 0 tanpa alasan');
    expect(teks).toContain('lewat aplikasi');
  });
});

describe('bangunSql', () => {
  /** CSV "setelah disetujui" dari usulan apa adanya, dengan penyesuaian per kasus. */
  function csvDari(data, ubah = () => {}) {
    const u = bangunUsulan(data);
    const csv = {
      tiket: u.barisTiket.map((b) => ({ ...b })),
      part: u.barisPart.map((b) => ({ ...b })),
      lunas: u.barisLunas.map((b) => ({ ...b })),
    };
    ubah(csv);
    return csv;
  }
  const buat = (ubah) => bangunSql(backupTiruan(), csvDari(backupTiruan(), ubah), { sidikJari: 'abc123', waktuBuat: '2026-12-12T02:00:00.000Z' });

  it('satu transaksi, kepala mencatat Backup, dan tidak ada UPDATE selain ke services', () => {
    const { sql, angka } = buat();
    expect(sql).toMatch(/^-- Penyesuaian data lama/);
    expect(sql).toContain('SHA-256 Backup: abc123');
    expect(sql).toContain('2026-12-12T01:00:00.000Z');
    expect(sql).toMatch(/\nbegin;\n/);
    expect(sql).toMatch(/\ncommit;\n$/);
    // 7 tiket diisi merek (NS-1, 2, 3 dan Lenovo di NS-7 sampai NS-10), 3 diisi jenis kerusakan.
    expect(angka).toEqual({ merek: 7, jenis: 3, part: 2, lunas: 1 });
    // "on commit drop" hanya membuang tabel sementara milik skrip ini sendiri.
    // Literal teks dikosongkan dulu: "Baterai drop" adalah isi data, bukan perintah DROP.
    const pernyataan = sql
      .replace(/--.*\n/g, '\n')
      .replace(/'(?:[^']|'')*'/g, "''")
      .replace(/on commit drop/g, '');
    expect([...pernyataan.matchAll(/\bupdate\s+(\w+)/gi)].map((m) => m[1].toLowerCase())).toEqual(Array(7 + 2 + 1).fill('services'));
    expect(pernyataan).not.toMatch(/\b(delete|insert|drop|truncate|alter)\b/i);
    expect(pernyataan).not.toMatch(/inventory_items\s+set|cost_price\s*=|min_stock\s*=|sell_price\s*=|final_cost\s*=|down_payment\s*=|balance\s*=/i);
  });

  it('hanya mengisi yang masih kosong', () => {
    const { sql } = buat();
    for (const baris of sql.split('\n').filter((b) => /^update services set brand/.test(b))) {
      expect(baris).toContain("case when btrim(brand) = '' then");
    }
    expect(sql).toContain("case when damage_types = '[]'::jsonb then");
    expect(sql).toContain("not (e ? 'partType')");
    expect(sql).toContain("e->>'kind' = 'manual'");
    const lunas = sql.split('\n').find((b) => b.includes("'biaya final rp 0:%'"));
    expect(lunas).toContain('not exists');
    expect(lunas).toContain("status::text = 'lunas'");
    expect(lunas).toContain('warranty_claim_of is null');
  });

  it('memuat penjaga ringkasan uang dan stok yang membatalkan transaksi', () => {
    const { sql } = buat();
    expect(sql).toContain('create temp table _nuara_sebelum on commit drop');
    expect(sql).toContain('sebelum is distinct from sesudah');
    expect(sql).toContain('raise exception');
    for (const tabel of ['services', 'expenses', 'incomes', 'sales', 'wallets', 'inventory_items']) expect(sql).toContain(`from ${tabel}`);
  });

  it('escape apostrof, dan catatan alasan lama bentuknya sama dengan entri alasan Rp 0 aplikasi', () => {
    const { sql } = buat();
    expect(sql).toContain("e->>'name' = 'LCD Pak Dodi''s'");
    const entri = sql.match(/coalesce\(history, '\[\]'::jsonb\) \|\| '(.*?)'::jsonb/)[1];
    expect(JSON.parse(entri)).toEqual([
      { at: '2026-12-12T02:00:00.000Z', status: 'edit', by: '', byName: 'Penyesuaian data lama', note: 'Biaya final Rp 0: alasan tidak tercatat (data lama)', internal: true, reason: 'alasan tidak tercatat (data lama)' },
    ]);
  });

  it('merek yang diketik Pemilik mengikuti ejaan yang sudah dipakai', () => {
    const { sql } = buat((c) => {
      c.tiket.find((b) => b.no_tiket === 'NS-4').merek_disetujui = 'asus';
    });
    expect(sql).toContain("then 'Asus' else brand end");
    expect(sql).not.toContain("'asus'");
  });

  it('baris ragu yang diisi Pemilik ikut ditulis; baris yang dikosongkan dilewati', () => {
    const { sql, angka } = buat((c) => {
      c.tiket.find((b) => b.no_tiket === 'NS-1').merek_disetujui = '';
      c.tiket.find((b) => b.no_tiket === 'NS-1').jenis_disetujui = '';
      c.tiket.find((b) => b.no_tiket === 'NS-4').jenis_disetujui = 'Upgrade SSD atau RAM';
    });
    expect(angka.merek).toBe(6);
    expect(sql).toContain('"Upgrade SSD atau RAM"');
    const tiketDiisi = sql.split('\n').filter((b) => /^update services set (brand|damage_types)/.test(b));
    expect(tiketDiisi.some((b) => b.includes(id(1)))).toBe(false);
  });

  it('Pemilik mengeluarkan tiket dari daftar Lunas Rp 0 = tanpa catatan', () => {
    const { angka, sql } = buat((c) => {
      c.lunas = [];
    });
    expect(angka.lunas).toBe(0);
    expect(sql).not.toContain('"byName":"Penyesuaian data lama"');
  });

  it('keluaran deterministik untuk masukan yang sama', () => {
    expect(buat().sql).toBe(buat().sql);
  });

  describe('menolak CSV yang tidak beres, dengan semua masalah dilaporkan sekaligus', () => {
    const tolak = (ubah, pola) => expect(() => buat(ubah)).toThrow(pola);

    it('id bukan UUID, tidak ada di Backup, atau ganda', () => {
      tolak((c) => (c.tiket[0].id = '123'), /baris 2: id bukan UUID/);
      tolak((c) => (c.tiket[0].id = id(99)), /tidak ada di Backup/);
      tolak((c) => c.tiket.push({ ...c.tiket[0] }), /id ganda/);
    });

    it('isian terlalu panjang atau bermuatan karakter kontrol', () => {
      tolak((c) => (c.tiket[0].merek_disetujui = 'A'.repeat(BRAND_MAX + 1)), /lebih dari 60 huruf/);
      tolak((c) => (c.tiket[0].jenis_disetujui = Array.from({ length: DAMAGE_TYPES_MAX + 1 }, (_, i) => `J${i}`).join(' | ')), /lebih dari 12/);
      tolak((c) => (c.tiket[0].jenis_disetujui = 'B'.repeat(DAMAGE_TYPE_MAX + 1)), /lebih dari 80 huruf/);
      tolak((c) => (c.part[0].jenis_disetujui = 'C'.repeat(PART_TYPE_MAX + 1)), /jenis part lebih dari 60/);
      tolak((c) => (c.tiket[0].merek_disetujui = 'As\u0000us'), /karakter kontrol/);
    });

    it('baris part yang tidak cocok dengan Backup, dan Lunas Rp 0 yang bukan Lunas Rp 0', () => {
      tolak((c) => (c.part[0].nama_part = 'Nama lain'), /tidak cocok dengan Backup/);
      tolak((c) => (c.part[0].urutan = '9'), /urutan baris part tidak ada/);
      tolak((c) => (c.lunas[0].id = id(8)), /bukan tiket Lunas Rp 0 tanpa alasan/);
    });

    it('melaporkan beberapa masalah sekaligus', () => {
      try {
        buat((c) => {
          c.tiket[0].id = '1';
          c.part[0].nama_part = 'x';
        });
        expect.unreachable();
      } catch (galat) {
        expect(galat.message).toMatch(/^2 masalah/);
      }
    });
  });

  it('lit menggandakan apostrof dan tidak menambah apa pun', () => {
    expect(lit("a'b''c")).toBe("'a''b''''c'");
  });
});

const snake = (k) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const keBaris = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [snake(k), v]));
const camelSet = (set) => [...set].map(snake).sort();

const folderTabel = [];
afterAll(() => folderTabel.forEach((f) => rmSync(f, { recursive: true, force: true })));

/**
 * Folder ekspor tabel dari Backup tiruan, sengaja lebih "kotor" daripada ekspor-baca.sql: memuat kolom pribadi
 * dan riwayat utuh dengan nama staf, supaya terbukti pembacanya yang membuangnya.
 */
function tulisTabel() {
  const folder = mkdtempSync(join(tmpdir(), 'tabel-'));
  folderTabel.push(folder);
  const b = backupTiruan();
  const riwayatLain = [{ at: '2026-11-20T03:10:00Z', status: 'diterima', byName: 'Sari Dewi', note: 'Pelanggan minta dihubungi lewat WA' }];
  const services = b.collections.services.map((s) => keBaris({ ...s, history: [...riwayatLain, ...s.history], secretKind: 'pin' }));
  const inventory = b.collections.inventory.map(keBaris);
  writeFileSync(join(folder, 'services.json'), JSON.stringify(services));
  writeFileSync(join(folder, 'inventory_items.json'), JSON.stringify(inventory));
  writeFileSync(join(folder, 'organizations.json'), JSON.stringify([{ name: 'Nuara', settings: b.organization.settings }]));
  writeFileSync(join(folder, 'meta.json'), JSON.stringify({ diekspor: '2026-12-12T02:00:00+00:00', jumlah: { services: services.length, inventory_items: inventory.length } }));
  return folder;
}
const ubahBerkas = (folder, nama, fn) => {
  const jalur = join(folder, nama);
  writeFileSync(jalur, JSON.stringify(fn(JSON.parse(readFileSync(jalur, 'utf8')))));
};

describe('bacaTabel (ekspor tabel baca-saja)', () => {
  it('menghasilkan usulan yang sama dengan jalur Backup', () => {
    const { data } = bacaTabel(tulisTabel());
    const lewatTabel = bangunUsulan(data);
    const lewatBackup = bangunUsulan(backupTiruan());
    expect(lewatTabel.barisTiket).toEqual(lewatBackup.barisTiket);
    expect(lewatTabel.barisPart).toEqual(lewatBackup.barisPart);
    expect(lewatTabel.barisLunas).toEqual(lewatBackup.barisLunas);
    expect(lewatTabel.barisBarang).toEqual(lewatBackup.barisBarang);
  });

  it('membuang kolom pribadi dan riwayat selain alasan Rp 0, dan menyebut nama kolom yang dibuang', () => {
    const { data } = bacaTabel(tulisTabel());
    const teks = JSON.stringify(data);
    expect(teks).not.toMatch(/Rahasia Pelanggan|081200000000|Sari Dewi|dihubungi lewat WA|"pin"/);
    expect(data.kolomDiabaikan).toEqual(['customer_name', 'customer_phone', 'secret_kind']);
    const bertanda = data.collections.services.find((s) => s.serviceNo === 'NS-9');
    expect(bertanda.history).toEqual([{ note: 'Biaya final Rp 0: servis ulang' }]);
    expect(data.collections.services.find((s) => s.serviceNo === 'NS-1').history).toEqual([]);
    expect(Object.keys(data.collections.services[0]).every((k) => k !== 'customerName')).toBe(true);
    expect(ringkasan(data, bangunUsulan(data))).toContain('Kolom di ekspor yang tidak dibaca alat dan dibuang: customer_name, customer_phone, secret_kind');
  });

  it('membaca nama kolom camelCase, kolom jsonb yang diekspor sebagai teks, dan pengaturan kosong', () => {
    const folder = tulisTabel();
    ubahBerkas(folder, 'services.json', (baris) => baris.map((r) => ({ ...r, spareparts: JSON.stringify(r.spareparts), damage_types: JSON.stringify(r.damage_types), finalCost: r.final_cost })));
    ubahBerkas(folder, 'organizations.json', () => ({ settings: null }));
    const { data } = bacaTabel(folder);
    expect(data.collections.services[0].spareparts).toHaveLength(1);
    expect(data.collections.services[0].finalCost).toBe(300000);
    expect(data.organization.settings).toEqual({});
  });

  it('galat berbahasa Indonesia untuk berkas hilang, rusak, terpotong, atau tanpa pengaturan', () => {
    const tolak = (mutasi, pola) => {
      const folder = tulisTabel();
      mutasi(folder);
      expect(() => bacaTabel(folder)).toThrow(pola);
    };
    tolak((f) => rmSync(join(f, 'inventory_items.json')), /inventory_items\.json tidak ada.*ekspor-baca\.sql/);
    tolak((f) => writeFileSync(join(f, 'services.json'), '{rusak'), /services\.json bukan JSON/);
    tolak((f) => ubahBerkas(f, 'services.json', () => ({ a: 1 })), /harus berisi daftar baris/);
    tolak((f) => ubahBerkas(f, 'services.json', () => [1]), /baris 1 bukan objek/);
    tolak((f) => ubahBerkas(f, 'services.json', () => []), /tidak memuat tiket/);
    tolak((f) => ubahBerkas(f, 'services.json', (b) => b.slice(0, 3)), /Jumlah baris.*meta\.json/);
    tolak((f) => ubahBerkas(f, 'organizations.json', () => [{ name: 'Nuara' }]), /harus memuat kolom settings/);
    tolak((f) => ubahBerkas(f, 'services.json', (b) => b.map((r) => ({ ...r, spareparts: '{rusak' }))), /spareparts bukan JSON/);
  });

  it('sidik jari tetap untuk isi yang sama dan berubah bila satu berkas berubah; tanggal dari meta.json', () => {
    const folder = tulisTabel();
    const a = bacaTabel(folder);
    expect(bacaTabel(folder).sidikJari).toBe(a.sidikJari);
    expect(a.sidikJari).toMatch(/^[0-9a-f]{64}$/);
    expect(a.data.exportedAt).toBe('2026-12-12T02:00:00+00:00');
    ubahBerkas(folder, 'inventory_items.json', (b) => b.map((r) => ({ ...r, stock: r.stock + 1 })));
    expect(bacaTabel(folder).sidikJari).not.toBe(a.sidikJari);
  });

  it('tanpa meta.json tetap terbaca, tanggalnya dari berkas', () => {
    const folder = tulisTabel();
    rmSync(join(folder, 'meta.json'));
    expect(bacaTabel(folder).data.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('sumbernya disebut "ekspor tabel" di ringkasan, kepala SQL, dan galat CSV', () => {
    const { data, sidikJari } = bacaTabel(tulisTabel());
    expect(ringkasan(data, bangunUsulan(data))).toContain('Tiket aktif di ekspor tabel: 9');
    const csv = { tiket: [{ id: id(1), merek_disetujui: 'Asus', jenis_disetujui: '' }], part: [], lunas: [{ id: id(7) }] };
    const { sql } = bangunSql(data, csv, { sidikJari: 'abc123' });
    expect(sql).toContain('SHA-256 ekspor tabel: abc123');
    expect(sql).toContain('bertanggal 2026-12-12T02:00:00+00:00');
    expect(sidikJari).toMatch(/^[0-9a-f]{64}$/);
    expect(() => bangunSql(data, { tiket: [{ id: id(99), merek_disetujui: 'x', jenis_disetujui: '' }], part: [], lunas: [] })).toThrow(/tidak ada di ekspor tabel ini/);
  });
});

describe('ekspor-baca.sql', () => {
  const mentah = readFileSync(join(ALAT, 'ekspor-baca.sql'), 'utf8');
  const perintah = mentah.split('\n').filter((b) => !b.trim().startsWith('--')).join('\n');

  it('hanya membaca: transaksi read only dan tanpa pernyataan penulisan', () => {
    expect(perintah).toMatch(/begin transaction isolation level repeatable read read only;/);
    expect(perintah).not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do)\b/i);
  });

  it('tidak menyebut kolom pribadi', () => {
    expect(perintah).not.toMatch(/customer|phone|secret|passcode|password|pattern/i);
  });

  it('kolom tiket dan barang yang diambil persis sama dengan yang dibaca pembaca tabel', () => {
    const blok = (awal, akhir) => perintah.slice(perintah.indexOf(awal), perintah.indexOf(akhir));
    const kolom = (teks, awalan) => [...new Set([...teks.matchAll(new RegExp(`\\b${awalan}\\.([a-z_]+)`, 'g'))].map((m) => m[1]))].sort();
    expect(kolom(blok('\\o services.json', '\\o inventory_items.json'), 's')).toEqual(camelSet(DIBACA_TIKET));
    expect(kolom(blok('\\o inventory_items.json', '\\o organizations.json'), 'i')).toEqual(camelSet(DIBACA_BARANG));
  });

  it('tidak tertelan aturan *.sql di .gitignore folder alat (hasil produksi tak boleh ter-commit, skrip ini harus)', () => {
    const aturan = readFileSync(join(ALAT, '..', '..', '.gitignore'), 'utf8').split('\n').map((b) => b.trim());
    const sql = aturan.indexOf('scripts/data-lama/*.sql');
    expect(sql).toBeGreaterThanOrEqual(0);
    expect(aturan.indexOf('!scripts/data-lama/ekspor-baca.sql')).toBeGreaterThan(sql);
  });

  it('menulis keempat berkas yang dibaca alat, dengan jumlah baris di meta.json', () => {
    for (const nama of ['services.json', 'inventory_items.json', 'organizations.json', 'meta.json']) expect(perintah).toContain(`\\o ${nama}`);
    expect(perintah).toMatch(/'jumlah'/);
  });
});

describe('antarmuka baris perintah', () => {
  const kerja = mkdtempSync(join(tmpdir(), 'data-lama-'));
  afterAll(() => rmSync(kerja, { recursive: true, force: true }));
  const jalan = (skrip, ...argumen) => spawnSync(process.execPath, [join(ALAT, skrip), ...argumen], { encoding: 'utf8' });

  it('usulan.mjs lalu buat-sql.mjs menghasilkan CSV dan data-lama.sql, tanpa data pelanggan', () => {
    const berkas = join(kerja, 'backup.json');
    const hasil = join(kerja, 'hasil');
    writeFileSync(berkas, JSON.stringify(backupTiruan()));
    const satu = jalan('usulan.mjs', berkas, hasil);
    expect(satu.status, satu.stderr).toBe(0);
    for (const nama of ['usulan-tiket.csv', 'usulan-pembelian-luar.csv', 'lunas-rp0.csv', 'barang-modal-nol.csv', 'ringkasan.txt']) {
      expect(readFileSync(join(hasil, nama), 'utf8').length, nama).toBeGreaterThan(0);
    }
    expect(readFileSync(join(hasil, 'usulan-tiket.csv'), 'utf8').charCodeAt(0)).toBe(0xfeff);
    for (const nama of ['usulan-tiket.csv', 'usulan-pembelian-luar.csv', 'lunas-rp0.csv', 'barang-modal-nol.csv']) {
      expect(readFileSync(join(hasil, nama), 'utf8')).not.toMatch(/Rahasia Pelanggan|081200000000/);
    }
    const dua = jalan('buat-sql.mjs', berkas, hasil);
    expect(dua.status, dua.stderr).toBe(0);
    const sql = readFileSync(join(hasil, 'data-lama.sql'), 'utf8');
    expect(sql).toMatch(/SHA-256 Backup: [0-9a-f]{64}/);
    expect(dua.stdout).toContain('TIDAK disentuh SQL');
  });

  it('--tabel: usulan.mjs lalu buat-sql.mjs dari folder ekspor, tanpa data pelanggan', () => {
    const tabel = tulisTabel();
    const hasil = join(kerja, 'hasil-tabel');
    const satu = jalan('usulan.mjs', '--tabel', tabel, hasil);
    expect(satu.status, satu.stderr).toBe(0);
    expect(satu.stdout).toContain('Tiket aktif di ekspor tabel');
    for (const nama of ['usulan-tiket.csv', 'usulan-pembelian-luar.csv', 'lunas-rp0.csv', 'barang-modal-nol.csv', 'ringkasan.txt']) {
      expect(readFileSync(join(hasil, nama), 'utf8')).not.toMatch(/Rahasia Pelanggan|081200000000|Sari Dewi/);
    }
    const dua = jalan('buat-sql.mjs', '--tabel', tabel, hasil);
    expect(dua.status, dua.stderr).toBe(0);
    expect(readFileSync(join(hasil, 'data-lama.sql'), 'utf8')).toMatch(/SHA-256 ekspor tabel: [0-9a-f]{64}/);
  });

  it('--tabel tanpa folder hasil memberi petunjuk pemakaian, folder yang kosong memberi galat', () => {
    expect(jalan('usulan.mjs', '--tabel', 'x').status).toBe(2);
    expect(jalan('buat-sql.mjs', '--tabel').stderr).toMatch(/--tabel <folder-tabel>/);
    const kosong = join(kerja, 'tabel-kosong');
    mkdirSync(kosong, { recursive: true });
    const hasil = jalan('usulan.mjs', '--tabel', kosong, join(kerja, 'hasil-x'));
    expect(hasil.status).toBe(1);
    expect(hasil.stderr).toMatch(/services\.json tidak ada/);
  });

  it('galat dilaporkan dengan kode keluar bukan 0 dan tanpa menulis SQL', () => {
    const hasil = join(kerja, 'kosong');
    mkdirSync(hasil, { recursive: true });
    const berkas = join(kerja, 'backup2.json');
    writeFileSync(berkas, JSON.stringify(backupTiruan()));
    const tanpaCsv = jalan('buat-sql.mjs', berkas, hasil);
    expect(tanpaCsv.status).toBe(1);
    expect(tanpaCsv.stderr).toMatch(/GAGAL: usulan-tiket\.csv tidak ada/);
    expect(jalan('usulan.mjs', join(kerja, 'tidak-ada.json'), hasil).status).toBe(1);
    expect(jalan('usulan.mjs').status).toBe(2);
    writeFileSync(join(kerja, 'bukan.json'), '{"app":"lain"}');
    expect(jalan('usulan.mjs', join(kerja, 'bukan.json'), hasil).stderr).toMatch(/bukan Backup/);
  });

  it('judul kolom yang diubah Pemilik ditolak dengan petunjuk', () => {
    const berkas = join(kerja, 'backup3.json');
    const hasil = join(kerja, 'hasil3');
    writeFileSync(berkas, JSON.stringify(backupTiruan()));
    execFileSync(process.execPath, [join(ALAT, 'usulan.mjs'), berkas, hasil]);
    const csv = readFileSync(join(hasil, 'usulan-tiket.csv'), 'utf8').replace('merek_disetujui', 'merek_ok');
    writeFileSync(join(hasil, 'usulan-tiket.csv'), csv);
    const hasilJalan = jalan('buat-sql.mjs', berkas, hasil);
    expect(hasilJalan.status).toBe(1);
    expect(hasilJalan.stderr).toMatch(/kolom merek_disetujui tidak ada. Jangan mengubah baris judul/);
  });
});
