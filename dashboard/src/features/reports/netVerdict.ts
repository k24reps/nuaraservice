import type { TranslationKey } from '@/i18n';
import { fmtPercent, fmtRp } from '@/lib/format';
import { interpolate } from '@/lib/business/notify';
import type { FinanceSummary } from '@/lib/business/finance';
import type { PeriodComparison } from '@/lib/business/reports';
import { fmtDateRange } from '@/lib/time';

export interface NetVerdict {
  /** Kalimat vonis: arus kas bersih, plus arahnya bila ada pembanding. */
  headline: string;
  /** Hitungannya, berlabel: Pemasukan − Pengeluaran = bersih. */
  source: string;
  /** Keterangan tentang pembanding, baris sendiri: bukan bagian dari hitungan. */
  note?: string;
}

export interface NetVerdictInput {
  rangeValid: boolean;
  summary: Pick<FinanceSummary, 'income' | 'expense' | 'net'>;
  /** Periode lalu benar-benar kosong, bukan "tidak berubah". */
  noBaseline: boolean;
  comparison: Pick<PeriodComparison, 'netDelta'> & { previous: Pick<FinanceSummary, 'net'> };
  prevFrom: string;
  prevTo: string;
}

/**
 * Kalimat vonis + hitungannya. Aturannya sengaja konservatif: ia hanya berani
 * menyebut "lebih baik / lebih buruk" kalau ADA dasar pembanding. Tanpa itu ia
 * menyebutkan laba apa adanya dan mengaku tidak bisa membandingkan, lebih
 * berguna daripada kalimat percaya diri yang dikarang.
 *
 * Hitungan dan catatan pembanding dua baris terpisah (L-95): dulu keduanya
 * disambung "·" dalam satu baris, jadi rumus dan pesan sistem tercampur.
 */
export function netVerdict(
  { rangeValid, summary, noBaseline, comparison, prevFrom, prevTo }: NetVerdictInput,
  t: (key: TranslationKey) => string,
): NetVerdict {
  if (!rangeValid) {
    return { headline: t('reports.rangeInvalid'), source: t('reports.rangeFix') };
  }
  const net = fmtRp(summary.net);
  const source = interpolate(t('reports.netSource'), {
    income: fmtRp(summary.income),
    expense: fmtRp(summary.expense),
    net,
  });
  if (noBaseline) {
    return {
      headline: interpolate(t('reports.netHeadline'), { net }),
      source,
      note: t('reports.noBaseline'),
    };
  }
  const d = comparison.netDelta;
  if (d === null || !Number.isFinite(d)) {
    return { headline: interpolate(t('reports.netHeadline'), { net }), source };
  }
  const dir = d >= 0 ? t('reports.better') : t('reports.worse');
  return {
    headline: interpolate(t('reports.netVsPrev'), { net, dir, pct: fmtPercent(Math.abs(d)) }),
    source,
    note: interpolate(t('reports.prevPeriod'), {
      range: fmtDateRange(prevFrom, prevTo),
      amount: fmtRp(comparison.previous.net),
    }),
  };
}
