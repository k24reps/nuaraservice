import { describe, expect, it } from 'vitest';
import { id } from './id';

/**
 * L-82 (G-07, P18.32): teks layar staf netral, tanpa sapaan ("Anda", "kamu", "-mu"). Pengecualian
 * tertulis, semuanya teks untuk PELANGGAN yang memang menyapa:
 *   - `tracking.*`: halaman lacak, menyapa "kamu" (teks lain dijaga trackingLayout.test.ts);
 *   - `terms.*` selain `terms.settings.*`: S&K yang dibaca pelanggan di nota dan halaman lacak;
 *   - `receipt.foot.*` dan `receipt.terms.*`: kalimat di kaki dan persetujuan pada nota cetak;
 *   - template pesan WhatsApp (`lib/business/notify.ts`), bukan bagian kamus.
 * `terms.settings.*` adalah layar pengaturan Pemilik, jadi tetap netral.
 */
const CUSTOMER_FACING = /^(tracking\.|terms\.(?!settings\.)|receipt\.(foot|terms)\.)/;
const SECOND_PERSON = /\b(\w*[a-z]mu|kamu|Anda|engkau)\b/i;

describe('Teks layar staf netral (L-82)', () => {
  it('kamus Indonesia: tak ada sapaan pada kunci layar staf', () => {
    const offenders = Object.entries(id)
      .filter(([k]) => !CUSTOMER_FACING.test(k))
      .filter(([, v]) => SECOND_PERSON.test(v))
      .map(([k, v]) => `${k}: ${v.slice(0, 90)}`);
    expect(offenders).toEqual([]);
  });

  it('pengecualian tertulis masih menyapa pelanggan (supaya pengecualiannya tak basi)', () => {
    expect(id['receipt.foot.thanks']).toMatch(/Anda/);
    expect(id['receipt.terms.agree']).toMatch(/Anda/);
    expect(id['terms.data.body']).toMatch(/Anda/);
    expect(id['tracking.subtitle']).toMatch(/perangkatmu/);
  });

  it('string layar yang ditulis di kode (bukan kamus) juga netral', () => {
    // Berkas yang memuat teks pelanggan tetap menyapa: template WhatsApp. serverMessage.ts memuat
    // pesan server lama ("... Anda") sebagai pola yang DIGANTI, bukan sebagai teks layar.
    const allowed = new Set(['/src/lib/business/notify.ts', '/src/lib/business/serverMessage.ts']);
    const files = import.meta.glob(['/src/**/*.ts', '/src/**/*.tsx', '!/src/**/*.test.ts', '!/src/**/*.test.tsx', '!/src/i18n/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(files)) {
      if (allowed.has(file)) continue;
      src.split('\n').forEach((line, i) => {
        const t = line.trim();
        // Komentar kode boleh menyebut kata itu (mis. penjelasan "teks Anda").
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
        // Hanya isi literal string: "kamu" dan akhiran "-mu" (L-83; dulu hanya "Anda", sehingga
        // "Periksa koneksi internetmu" di authError.ts lolos dari L-82).
        for (const lit of line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? []) {
          if (SECOND_PERSON.test(lit)) offenders.push(`${file}:${i + 1}: ${t.slice(0, 80)}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
