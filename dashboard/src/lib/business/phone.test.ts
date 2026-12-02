import { describe, expect, it } from 'vitest';
import { canonicalIdPhone, displayIdPhone, searchablePhone } from './phone';
import { normalizePhone } from './customers';

describe('canonicalIdPhone (F-01.3, L-75)', () => {
  it('"0812 3456 7890" disimpan sebagai "6281234567890"', () => {
    expect(canonicalIdPhone('0812 3456 7890')).toBe('6281234567890');
  });

  it('08xx, 628xx, dan +628xx menjadi satu bentuk', () => {
    expect(canonicalIdPhone('081234567890')).toBe('6281234567890');
    expect(canonicalIdPhone('6281234567890')).toBe('6281234567890');
    expect(canonicalIdPhone('+6281234567890')).toBe('6281234567890');
    expect(canonicalIdPhone('+62 812-3456-7890')).toBe('6281234567890');
  });

  it('spasi, titik, tanda hubung, dan kurung diabaikan', () => {
    expect(canonicalIdPhone('(0812) 3456.7890')).toBe('6281234567890');
    expect(canonicalIdPhone('  0812-3456-7890  ')).toBe('6281234567890');
    expect(canonicalIdPhone('0812.3456.7890')).toBe('6281234567890');
  });

  it('"0812" dan nomor yang terlalu pendek ditolak', () => {
    expect(canonicalIdPhone('0812')).toBeNull();
    expect(canonicalIdPhone('08123456')).toBeNull(); // 8 digit
    expect(canonicalIdPhone('081234567')).toBeNull(); // 9 digit
    expect(canonicalIdPhone('62812345')).toBeNull();
  });

  it('batas panjang: 08xx 10-13 digit, 628xx 11-14 digit', () => {
    expect(canonicalIdPhone('0812345678')).toBe('62812345678'); // 10 digit
    expect(canonicalIdPhone('0812345678901')).toBe('628123456789' + '01'); // 13 digit
    expect(canonicalIdPhone('08123456789012')).toBeNull(); // 14 digit
    expect(canonicalIdPhone('62812345678')).toBe('62812345678'); // 11 digit
    expect(canonicalIdPhone('62812345678901')).toBe('62812345678901'); // 14 digit
    expect(canonicalIdPhone('628123456789012')).toBeNull(); // 15 digit
  });

  it('hasil selalu 628 diikuti 8 sampai 11 digit', () => {
    for (const input of ['0812345678', '081234567890', '0812345678901', '+62 811 222 333 44', '6285555555555']) {
      expect(canonicalIdPhone(input), input).toMatch(/^628\d{8,11}$/);
    }
  });

  it('bukan nomor seluler Indonesia: ditolak', () => {
    expect(canonicalIdPhone('')).toBeNull();
    expect(canonicalIdPhone('   ')).toBeNull();
    expect(canonicalIdPhone('021 5551234')).toBeNull(); // telepon rumah
    expect(canonicalIdPhone('8123456789')).toBeNull(); // tanpa 0 atau 62
    expect(canonicalIdPhone('+1 202 555 0143')).toBeNull(); // kode negara lain
    expect(canonicalIdPhone('+0812 3456 7890')).toBeNull(); // "+" dengan 0
    expect(canonicalIdPhone('0812 3456 abcd')).toBeNull(); // huruf
    expect(canonicalIdPhone('0812-3456-7890 ext 5')).toBeNull();
    expect(canonicalIdPhone('0812+3456+7890')).toBeNull(); // "+" di tengah
  });

  it('pencocokan pelanggan tetap menyamakan nomor lama 08xx dengan bentuk simpan baru', () => {
    expect(normalizePhone(canonicalIdPhone('0812 3456 7890') as string)).toBe(normalizePhone('081234567890'));
  });
});

describe('displayIdPhone (nota, L-78, P28.1)', () => {
  it('nomor seragam dicetak berbentuk lokal, empat digit per kelompok', () => {
    expect(displayIdPhone('6281234567890')).toBe('0812 3456 7890');
    expect(displayIdPhone('628123456789')).toBe('0812 3456 789');
    expect(displayIdPhone('62812345678')).toBe('0812 3456 78');
  });
  it('nomor lama 08xx dan +62 dibaca sama', () => {
    expect(displayIdPhone('081234567890')).toBe('0812 3456 7890');
    expect(displayIdPhone('+62 812-3456-7890')).toBe('0812 3456 7890');
  });
  it('nomor yang tak bisa diseragamkan dicetak apa adanya (dipangkas)', () => {
    expect(displayIdPhone('  12345 ')).toBe('12345');
    expect(displayIdPhone('021-555')).toBe('021-555');
  });
});

describe('searchablePhone (L-83)', () => {
  it('hanya digit, awalan 62 disamakan dengan 0', () => {
    expect(searchablePhone('+62 812-3456-7890')).toBe('081234567890');
    expect(searchablePhone('6281234567890')).toBe('081234567890');
    expect(searchablePhone('0812 3456')).toBe('08123456');
    expect(searchablePhone('812')).toBe('812');
    expect(searchablePhone('')).toBe('');
  });
});
