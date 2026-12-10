import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Term } from '@/components/ui';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { fmtNumber, fmtRp } from '@/lib/format';
import { categoryLabel } from '@/lib/business/overhead';
import { interpolate } from '@/lib/business/notify';
import type { FinanceSummary, WalletMovement } from '@/lib/business/finance';
import type { Wallet } from '@/data/types';

/** Arus non-operasional satu kategori: masuk (+) atau keluar (−). Tak dijumlah antar arah. */
export interface OutsideFlow {
  category: string;
  kind: 'income' | 'expense';
  amount: number;
}

interface BalancePanelProps {
  /** Wallet yang tampil (satu cabang: wallet bersama + wallet cabang itu). */
  wallets: readonly Wallet[];
  totalBalance: number;
  /** Bulan lalu: saldonya saldo sekarang, bukan akhir bulan itu. */
  pastMonth: boolean;
  monthLabel: string;
  moves: ReadonlyMap<string, WalletMovement>;
  /** Saldo awal bulan hanya bisa dihitung untuk bulan berjalan. */
  showOpening: boolean;
  /** Tampilan semua cabang: wallet milik seluruh usaha tak punya persamaan yang menutup. */
  orgWide: boolean;
  filteredWalletId: string | null;
  onPickWallet: (id: string | null) => void;
  summary: FinanceSummary;
  scopeSuffix: string;
  outside: readonly OutsideFlow[];
  /** Pengganti bagian wallet saat belum siap (memuat atau belum ada wallet); null bila siap. */
  walletsNote: ReactNode;
}

const TONE = { inc: 'text-success-foreground', exp: 'text-foreground' } as const;
/** Ambang wadah halaman (px): di atasnya rincian saldo terbuka sendiri dan berbentuk tabel. */
const WIDE_FROM = 642;

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtNumber(Math.abs(n))}`;

/**
 * Susunan B (L-94): strip saldo (Total + satu sel per wallet; ketuk sel menyaring Buku Kas), kartu
 * bulan berisi persamaan Pemasukan − Pengeluaran = Arus Kas Bersih, dan "Rincian saldo" berupa tabel
 * Awal/Masuk/Keluar/Transfer/Saldo per wallet. Rincian terbuka sendiri di wadah lebar dan tertutup di
 * wadah sempit; di wadah sempit tiap wallet menjadi satu blok bertumpuk (tanpa geser ke samping).
 * Mengembalikan dua kartu bersaudara: jarak antarnya dipegang induk.
 */
export function BalancePanel({
  wallets,
  totalBalance,
  pastMonth,
  monthLabel,
  moves,
  showOpening,
  orgWide,
  filteredWalletId,
  onPickWallet,
  summary,
  scopeSuffix,
  outside,
  walletsNote,
}: BalancePanelProps) {
  const t = useT();
  const detailId = useId();
  const card = useRef<HTMLDivElement>(null);
  // Bawaan: terbuka bila wadah lebar (diukur sekali sebelum cat pertama), tertutup bila sempit; sesudahnya pilihan Pemilik berlaku.
  const [detailOpen, setDetailOpen] = useState(false);
  useLayoutEffect(() => {
    const w = card.current?.getBoundingClientRect().width ?? 0;
    if (w >= WIDE_FROM) setDetailOpen(true);
  }, []);

  const flows = [
    { key: 'income', label: <>{t('finance.income')}{scopeSuffix}</>, value: summary.income, tone: TONE.inc },
    { key: 'expense', label: <>{t('finance.expense')}{scopeSuffix}</>, value: summary.expense, tone: TONE.exp },
    {
      key: 'net',
      label: (
        <>
          <Term id="arus-kas-bersih">{t('finance.netCash')}</Term>
          {scopeSuffix}
        </>
      ),
      value: summary.net,
      // Kas bersih netral selama positif; saat negatif ia berwarna peringatan,
      // karena di situlah pemilik perlu berhenti membaca.
      tone: summary.net < 0 ? 'text-warning-foreground' : TONE.exp,
    },
  ] as const;

  // Saldo awal: hanya bulan berjalan, dan tidak untuk wallet milik seluruh usaha di tampilan semua cabang
  // (pergerakan per cabang tak menutup persamaannya).
  const opening = (w: Wallet): number | null => {
    const m = moves.get(w.id);
    if (!m || !showOpening || (orgWide && !w.outletId)) return null;
    return w.balance - (m.in - m.out + m.transfer);
  };
  const openings = wallets.map(opening);
  const totalOpening = openings.every((o) => o !== null) ? openings.reduce<number>((n, o) => n + (o ?? 0), 0) : null;
  const sum = (pick: (m: WalletMovement) => number) =>
    wallets.reduce((n, w) => n + (moves.get(w.id) ? pick(moves.get(w.id)!) : 0), 0);
  const totalIn = sum((m) => m.in);
  const totalOut = sum((m) => m.out);
  const totalTransfer = sum((m) => m.transfer);

  // Catatan kaki: masuk dan keluar di tabel memuat arus di luar arus kas, jadi tak sama dengan Pemasukan
  // dan Pengeluaran di atasnya. Per arah, tidak dijumlah silang (kas lebih masuk, kasbon keluar).
  const notePart = (kind: OutsideFlow['kind']) => {
    const rows = outside.filter((o) => o.kind === kind);
    if (rows.length === 0) return null;
    const total = rows.reduce((n, o) => n + o.amount, 0);
    const what = rows
      .map((o) => {
        const name = categoryLabel(o.category).toLowerCase();
        return rows.length === 1 ? name : `${name} ${fmtRp(o.amount)}`;
      })
      .join(', ');
    return interpolate(t(kind === 'income' ? 'finance.noteIn' : 'finance.noteOut'), { amount: fmtRp(total), what });
  };
  const noteParts = [notePart('income'), notePart('expense')].filter((p): p is string => p !== null);

  // Kolom Awal tak ada di bulan lalu: header, sel, dan jumlah kolom grid ikut berkurang.
  const cellLine = 'min-w-0 bg-card shadow-[inset_-1px_-1px_0_0_var(--color-border)]';
  const cols = cn(
    'grid items-baseline gap-x-3',
    showOpening ? 'grid-cols-[minmax(0,1.5fr)_repeat(5,minmax(0,1fr))]' : 'grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))]',
  );
  const stacked = '@max-[641px]/finance:flex @max-[641px]/finance:items-baseline @max-[641px]/finance:justify-between @max-[641px]/finance:gap-3';
  const labelled = 'before:text-xs before:font-sans before:text-muted-foreground @max-[641px]/finance:before:content-[attr(data-label)] @min-[642px]/finance:before:hidden';
  const cell = cn('font-mono text-sm tabular-nums [overflow-wrap:anywhere] @min-[642px]/finance:text-right', stacked, labelled);

  return (
    <>
      {!walletsNote ? (
        <div className="overflow-hidden rounded-2xl bg-card shadow-panel ring-1 ring-border/60">
        {/* Garis antar sel: bayangan dalam kanan-bawah tiap sel, dan -mr/-mb menyembunyikan garis di tepi kartu.
            Dengan begitu sel terakhir yang sendirian di barisnya tak meninggalkan petak kosong berwarna. */}
        <ul
          aria-label={t('finance.walletsAria')}
          className="-mr-px -mb-px grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] @max-[641px]/finance:grid-cols-2"
        >
          <li className={cn(cellLine, '@max-[641px]/finance:col-span-2')}>
            {filteredWalletId ? (
              <button
                type="button"
                aria-label={t('finance.allWallets')}
                onClick={() => onPickWallet(null)}
                className="grid h-full w-full gap-0.5 bg-muted/60 px-4 py-3 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <TotalCell t={t} pastMonth={pastMonth} orgWide={orgWide} count={wallets.length} total={totalBalance} />
              </button>
            ) : (
              <div className="grid h-full gap-0.5 bg-muted/60 px-4 py-3">
                <TotalCell t={t} pastMonth={pastMonth} orgWide={orgWide} count={wallets.length} total={totalBalance} />
              </div>
            )}
          </li>
          {wallets.map((w) => {
            const picked = filteredWalletId === w.id;
            return (
              <li key={w.id} className={cn(cellLine, '@max-[641px]/finance:last:even:col-span-2')}>
                <button
                  type="button"
                  aria-pressed={picked}
                  onClick={() => onPickWallet(w.id)}
                  className={cn(
                    'grid h-full min-h-16 w-full content-start gap-0.5 px-4 py-3 text-left @max-[641px]/finance:px-3 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-[4.5rem]',
                    picked && 'bg-accent/60',
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', picked ? 'bg-primary' : 'bg-primary/30')} />
                    <span className="[overflow-wrap:anywhere]">{w.name}</span>
                  </span>
                  <strong className="font-mono text-base font-semibold tabular-nums [overflow-wrap:anywhere] @max-[641px]/finance:text-sm">
                    {fmtRp(w.balance)}
                  </strong>
                </button>
              </li>
            );
          })}
        </ul>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card text-card-foreground shadow-panel ring-1 ring-border/60">
          {walletsNote}
        </div>
      )}

      <div
        ref={card}
        className="overflow-hidden rounded-2xl bg-card text-card-foreground shadow-panel ring-1 ring-border/60"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-3.5 @max-[641px]/finance:px-4">
          <span className="text-xs font-medium text-muted-foreground">{monthLabel}</span>
          {!walletsNote && (
            <button
              type="button"
              aria-expanded={detailOpen}
              aria-controls={detailId}
              onClick={() => setDetailOpen((v) => !v)}
              className="-mr-2 inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              {t('finance.detailToggle')}
              <ChevronDown
                aria-hidden
                className={cn('size-4 text-muted-foreground transition-transform motion-reduce:transition-none', detailOpen && 'rotate-180')}
              />
            </button>
          )}
        </div>

        <div
          role="list"
          aria-label={t('finance.summaryAria')}
          className="flex flex-wrap items-stretch gap-x-3 gap-y-2 px-5 pt-2 pb-4 @max-[641px]/finance:grid @max-[641px]/finance:gap-0 @max-[641px]/finance:px-4"
        >
          {flows.map((f, i) => (
            <FlowItem key={f.key} flow={f} operator={i === 0 ? null : i === 1 ? '−' : '='} />
          ))}
        </div>

        {!walletsNote && detailOpen && (
          <div id={detailId} className="border-t border-border px-5 py-4 @max-[641px]/finance:px-4">
            <div role="table" aria-label={t('finance.detailToggle')} className="grid gap-0">
              <div
                role="row"
                className={cn(cols, 'border-b border-border pb-2 text-xs text-muted-foreground @max-[641px]/finance:sr-only')}
              >
                <span role="columnheader">{t('finance.colWallet')}</span>
                {showOpening && <span role="columnheader" className="text-right">{t('finance.eqOpening')}</span>}
                <span role="columnheader" className="text-right">{t('finance.eqIn')}</span>
                <span role="columnheader" className="text-right">{t('finance.eqOut')}</span>
                <span role="columnheader" className="text-right">{t('finance.transfer')}</span>
                <span role="columnheader" className="text-right">{t(pastMonth ? 'finance.balanceNow' : 'finance.eqBalance')}</span>
              </div>
              {wallets.map((w, i) => {
                const m = moves.get(w.id);
                const open = openings[i];
                return (
                  <div
                    key={w.id}
                    role="row"
                    className={cn(
                      cols,
                      'border-b border-border py-2.5 last:border-b-0',
                      '@max-[641px]/finance:flex @max-[641px]/finance:flex-col @max-[641px]/finance:items-stretch @max-[641px]/finance:gap-1',
                    )}
                  >
                    <span role="rowheader" className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] @max-[641px]/finance:mb-0.5">
                      {w.name}
                      {orgWide && !w.outletId && (
                        <span className="block text-xs font-normal text-muted-foreground">{t('finance.branchMove')}</span>
                      )}
                    </span>
                    {showOpening && (
                      <span role="cell" data-label={t('finance.eqOpening')} className={cell}>
                        {open === null ? '–' : fmtNumber(open)}
                      </span>
                    )}
                    <span role="cell" data-label={t('finance.eqIn')} className={cn(cell, m?.in ? TONE.inc : 'text-muted-foreground')}>
                      {m ? (m.in ? `+${fmtNumber(m.in)}` : '0') : '–'}
                    </span>
                    <span role="cell" data-label={t('finance.eqOut')} className={cn(cell, !m?.out && 'text-muted-foreground')}>
                      {m ? (m.out ? `−${fmtNumber(m.out)}` : '0') : '–'}
                    </span>
                    <span
                      role="cell"
                      data-label={t('finance.transfer')}
                      className={cn(cell, m && m.transfer === 0 && 'text-muted-foreground')}
                    >
                      {m && m.transfer !== 0 ? signed(m.transfer) : '–'}
                    </span>
                    <span
                      role="cell"
                      data-label={t(pastMonth ? 'finance.balanceNow' : 'finance.eqBalance')}
                      className={cn(
                        cell,
                        'font-semibold',
                        '@max-[641px]/finance:mt-0.5 @max-[641px]/finance:border-t @max-[641px]/finance:border-border @max-[641px]/finance:pt-1.5',
                      )}
                    >
                      {fmtNumber(w.balance)}
                    </span>
                  </div>
                );
              })}
              <div
                role="row"
                className={cn(
                  cols,
                  'border-t-2 border-border pt-2.5',
                  '@max-[641px]/finance:flex @max-[641px]/finance:flex-col @max-[641px]/finance:items-stretch @max-[641px]/finance:gap-1',
                )}
              >
                <span role="rowheader" className="text-sm font-semibold">{t('finance.totalRow')}</span>
                {showOpening && (
                  <span role="cell" data-label={t('finance.eqOpening')} className={cn(cell, 'font-semibold')}>
                    {totalOpening === null ? '–' : fmtNumber(totalOpening)}
                  </span>
                )}
                <span role="cell" data-label={t('finance.eqIn')} className={cn(cell, TONE.inc, 'font-semibold')}>
                  {`+${fmtNumber(totalIn)}`}
                </span>
                <span role="cell" data-label={t('finance.eqOut')} className={cn(cell, 'font-semibold')}>
                  {`−${fmtNumber(totalOut)}`}
                </span>
                <span role="cell" data-label={t('finance.transfer')} className={cn(cell, 'font-semibold', totalTransfer === 0 && 'text-muted-foreground')}>
                  {totalTransfer === 0 ? '0' : signed(totalTransfer)}
                </span>
                <span role="cell" data-label={t(pastMonth ? 'finance.balanceNow' : 'finance.eqBalance')} className={cn(cell, 'font-semibold')}>
                  {fmtNumber(totalBalance)}
                </span>
              </div>
            </div>
            {noteParts.length > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                {interpolate(t('finance.tableNote'), { parts: noteParts.join(', ') })}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function TotalCell({
  t,
  pastMonth,
  orgWide,
  count,
  total,
}: {
  t: ReturnType<typeof useT>;
  pastMonth: boolean;
  orgWide: boolean;
  count: number;
  total: number;
}) {
  return (
    <>
      <span className="text-xs font-medium text-muted-foreground">
        {t(pastMonth ? 'finance.balanceNow' : 'finance.totalBalance')}
        <span className="font-mono font-normal">
          {' · '}
          {orgWide ? t('finance.branchPlusShared') : interpolate(t('finance.walletCount'), { n: String(count) })}
        </span>
      </span>
      {/* Rupiah panjang menyusut mengikuti lebar wadah, dan boleh patah daripada terpotong. */}
      <strong className="font-mono text-[length:clamp(1.25rem,4cqi,1.625rem)] leading-tight font-semibold tabular-nums [overflow-wrap:anywhere]">
        {fmtRp(total)}
      </strong>
    </>
  );
}

function FlowItem({
  flow,
  operator,
}: {
  flow: { key: string; label: ReactNode; value: number; tone: string };
  operator: string | null;
}) {
  const warn = flow.key === 'net' && flow.value < 0;
  return (
    <>
      {operator && (
        <span aria-hidden className="self-center font-mono text-lg text-muted-foreground @max-[641px]/finance:hidden">
          {operator}
        </span>
      )}
      <div
        role="listitem"
        data-tone={warn ? 'warn' : undefined}
        className={cn(
          'flex min-w-0 flex-col gap-0.5 py-2',
          // Hanya Arus Kas Bersih yang punya latar (peringatan bila negatif): ia sendiri yang diberi bantalan.
          flow.key === 'net' ? 'rounded-lg px-3 data-[tone=warn]:bg-warning/60 @max-[641px]/finance:-mx-3' : 'px-0',
          '@max-[641px]/finance:flex-row @max-[641px]/finance:items-center @max-[641px]/finance:justify-between @max-[641px]/finance:gap-3 @max-[641px]/finance:py-2.5',
          flow.key === 'net' ? '@max-[641px]/finance:mt-1' : flow.key === 'expense' && '@max-[641px]/finance:border-t @max-[641px]/finance:border-border',
        )}
      >
        <span className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{flow.label}</span>
        <strong
          className={cn(
            'inline-flex items-center gap-2 font-mono text-[length:clamp(1.125rem,3.6cqi,1.5rem)] font-semibold tabular-nums [overflow-wrap:anywhere] @max-[641px]/finance:text-base',
            flow.tone,
          )}
        >
          {warn && <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning-foreground" />}
          {fmtRp(flow.value)}
        </strong>
      </div>
    </>
  );
}
