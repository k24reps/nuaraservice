import { describe, expect, it } from 'vitest';
import { id } from '@/i18n/id';
import type { TranslationKey } from '@/i18n';
import { fmtRp } from '@/lib/format';
import { netVerdict, type NetVerdictInput } from './netVerdict';

const t = (key: TranslationKey) => id[key] as string;

/** Desember 2026 di toko Pemilik: Rp 6.450.000 masuk, Rp 4.850.000 keluar. */
const base: NetVerdictInput = {
  rangeValid: true,
  summary: { income: 6_450_000, expense: 4_850_000, net: 1_600_000 },
  noBaseline: true,
  comparison: { netDelta: null, previous: { net: 0 } },
  prevFrom: '2026-11-01',
  prevTo: '2026-11-30',
};

describe('netVerdict (L-95)', () => {
  it('tanpa pembanding: hitungan berlabel, catatan di baris sendiri', () => {
    const v = netVerdict(base, t);
    expect(v.headline).toBe(`Arus kas bersih ${fmtRp(1_600_000)}.`);
    expect(v.source).toBe(
      `Pemasukan ${fmtRp(6_450_000)} − Pengeluaran ${fmtRp(4_850_000)} = ${fmtRp(1_600_000)}`,
    );
    expect(v.note).toBe('Belum ada periode sebelumnya untuk dibandingkan.');
    // Rumus tak lagi disambung "·" dengan pesan sistem.
    expect(v.source).not.toContain('·');
    expect(v.source).not.toContain('periode');
  });

  it('dengan pembanding: hitungan sama, catatan memuat rentang dan angka periode lalu', () => {
    const v = netVerdict(
      { ...base, noBaseline: false, comparison: { netDelta: 0.25, previous: { net: 1_280_000 } } },
      t,
    );
    expect(v.headline).toContain('lebih baik');
    expect(v.headline).toContain('25');
    expect(v.source).toBe(netVerdict(base, t).source);
    expect(v.note).toMatch(/^Pembanding .+: /);
    expect(v.note).toContain(fmtRp(1_280_000));
    expect(v.note).not.toContain('·');
  });

  it('lebih buruk bila selisih negatif', () => {
    const v = netVerdict(
      { ...base, noBaseline: false, comparison: { netDelta: -0.4, previous: { net: 2_666_667 } } },
      t,
    );
    expect(v.headline).toContain('lebih buruk');
  });

  it('selisih tak terhingga atau kosong tidak mengarang pembanding', () => {
    for (const netDelta of [null, Number.POSITIVE_INFINITY, Number.NaN]) {
      const v = netVerdict({ ...base, noBaseline: false, comparison: { netDelta, previous: { net: 100 } } }, t);
      expect(v.headline).toBe(`Arus kas bersih ${fmtRp(1_600_000)}.`);
      expect(v.note).toBeUndefined();
    }
  });

  it('rentang tanggal tak valid: pesan perbaikan, tanpa catatan', () => {
    const v = netVerdict({ ...base, rangeValid: false }, t);
    expect(v.headline).toBe(id['reports.rangeInvalid']);
    expect(v.source).toBe(id['reports.rangeFix']);
    expect(v.note).toBeUndefined();
  });
});
