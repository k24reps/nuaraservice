import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Term } from '@/components/ui';
import { Button } from '@/components/dens/button';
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

/**
 * Saldo dan arus kas bulan itu dalam satu panel: total saldo, tiga angka bulan,
 * lalu tiap wallet sebagai baris yang membuka persamaan saldonya. Baris wallet
 * ditutup secara bawaan: persamaan lima angka hanya dibutuhkan saat mencocokkan
 * dengan laci atau rekening.
 */
export function BalancePanel({
  wallets,
  totalBalance,
  pastMonth,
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
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [outsideOpen, setOutsideOpen] = useState(false);
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });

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

  return (
    <div className="overflow-hidden rounded-2xl bg-card text-card-foreground shadow-panel ring-1 ring-border/60">
      {walletsNote ? (
        walletsNote
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 pt-4 pb-4 @max-[641px]/finance:px-4">
          <div className="grid min-w-0 gap-0.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t(pastMonth ? 'finance.balanceNow' : 'finance.totalBalance')}
            </span>
            {/* Rupiah panjang menyusut mengikuti lebar wadah, dan boleh patah daripada terpotong. */}
            <strong className="font-mono text-[length:clamp(1.625rem,5.5cqi,2.125rem)] leading-tight font-semibold tabular-nums [overflow-wrap:anywhere]">
              {fmtRp(totalBalance)}
            </strong>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {orgWide
              ? t('finance.branchPlusShared')
              : interpolate(t('finance.walletCount'), { n: String(wallets.length) })}
          </span>
        </div>
      )}

      <div
        role="list"
        aria-label={t('finance.summaryAria')}
        className="grid grid-cols-3 border-y border-border @max-[641px]/finance:grid-cols-1"
      >
        {flows.map((f) => (
          <div
            key={f.key}
            role="listitem"
            data-tone={f.key === 'net' && f.value < 0 ? 'warn' : undefined}
            className={cn(
              'flex min-w-0 flex-col gap-0.5 px-5 py-3.5 data-[tone=warn]:bg-warning/60',
              'not-first:border-l not-first:border-border',
              '@max-[641px]/finance:flex-row @max-[641px]/finance:items-center @max-[641px]/finance:justify-between @max-[641px]/finance:gap-3 @max-[641px]/finance:px-4 @max-[641px]/finance:py-3',
              '@max-[641px]/finance:not-first:border-l-0 @max-[641px]/finance:not-first:border-t',
            )}
          >
            <span className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{f.label}</span>
            <strong
              className={cn(
                'inline-flex items-center gap-2 font-mono text-lg font-semibold tabular-nums [overflow-wrap:anywhere] @max-[641px]/finance:text-base',
                f.tone,
              )}
            >
              {f.key === 'net' && f.value < 0 && (
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning-foreground" />
              )}
              {fmtRp(f.value)}
            </strong>
          </div>
        ))}
      </div>

      {!walletsNote && (
        <ul className="divide-y divide-border">
          {wallets.map((w) => {
            const m = moves.get(w.id);
            const isOpen = open.has(w.id);
            const filtered = filteredWalletId === w.id;
            const rows: { key: string; label: string; value: string; tone?: string; strong?: boolean }[] = [];
            if (m) {
              // Persamaan yang bisa dicocokkan dengan laci: saldo awal bulan + masuk − keluar ± transfer = saldo.
              // Pergerakan per cabang tak menutup persamaan wallet milik seluruh usaha, jadi awalnya dilewati.
              if (showOpening && (!orgWide || !!w.outletId)) {
                rows.push({
                  key: 'open',
                  label: t('finance.eqOpening'),
                  value: fmtNumber(w.balance - (m.in - m.out + m.transfer)),
                });
              }
              rows.push({ key: 'in', label: t('finance.eqIn'), value: `+${fmtNumber(m.in)}`, tone: TONE.inc });
              rows.push({ key: 'out', label: t('finance.eqOut'), value: `−${fmtNumber(m.out)}` });
              if (m.transfer !== 0) {
                rows.push({
                  key: 'trf',
                  label: t('finance.transfer'),
                  value: `${m.transfer > 0 ? '+' : '−'}${fmtNumber(Math.abs(m.transfer))}`,
                });
              }
              rows.push({ key: 'bal', label: t('finance.eqBalance'), value: fmtNumber(w.balance), strong: true });
            }
            return (
              <li key={w.id} className={cn(filtered && 'bg-accent/40')}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @max-[641px]/finance:px-4"
                  onClick={() => toggle(w.id)}
                >
                  <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-medium">
                    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', filtered ? 'bg-primary' : 'bg-primary/30')} />
                    <span className="[overflow-wrap:anywhere]">{w.name}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-2">
                    <strong className="font-mono text-base font-semibold tabular-nums">{fmtRp(w.balance)}</strong>
                    <ChevronDown
                      aria-hidden
                      className={cn('size-4 text-muted-foreground transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')}
                    />
                  </span>
                </button>
                {isOpen && (
                  <div className="pr-5 pb-4 pl-[2.375rem] @max-[641px]/finance:pr-4 @max-[641px]/finance:pl-[2.125rem]">
                    <dl className="grid grid-flow-col auto-cols-fr gap-x-3 @max-[641px]/finance:grid-flow-row @max-[641px]/finance:gap-y-1.5">
                      {rows.map((r) => (
                        <div
                          key={r.key}
                          className={cn(
                            'grid min-w-0 gap-0.5',
                            '@max-[641px]/finance:flex @max-[641px]/finance:items-baseline @max-[641px]/finance:justify-between @max-[641px]/finance:gap-3',
                            r.strong && '@max-[641px]/finance:mt-1 @max-[641px]/finance:border-t @max-[641px]/finance:border-border @max-[641px]/finance:pt-2',
                          )}
                        >
                          <dt className="text-xs text-muted-foreground">{r.label}</dt>
                          <dd
                            className={cn(
                              'font-mono text-sm tabular-nums [overflow-wrap:anywhere]',
                              r.tone,
                              r.strong && 'font-semibold',
                            )}
                          >
                            {r.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {orgWide && !w.outletId && (
                      <p className="mt-2 text-xs text-muted-foreground">{t('finance.branchMove')}</p>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 shadow-none pointer-coarse:h-11"
                      onClick={() => onPickWallet(w.id)}
                    >
                      {t(filtered ? 'finance.allWallets' : 'finance.viewLedger')}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal, prive, aset, dan kasbon menggerakkan saldo tetapi bukan pendapatan atau biaya: konteks,
          bukan angka keempat. Tanpa jumlah gabungan, karena arahnya berbeda (kas lebih masuk, kasbon keluar). */}
      {outside.length > 0 && (
        <div className="border-t border-border">
          <button
            type="button"
            aria-expanded={outsideOpen}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-sm outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @max-[641px]/finance:px-4"
            onClick={() => setOutsideOpen((v) => !v)}
          >
            <span className="min-w-0">
              <span className="font-medium">{t('finance.outsideFlow')}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                {interpolate(t('finance.outsideCount'), { n: String(outside.length) })}
              </span>
            </span>
            <ChevronDown
              aria-hidden
              className={cn('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', outsideOpen && 'rotate-180')}
            />
          </button>
          {outsideOpen && (
            <div className="px-5 pb-4 @max-[641px]/finance:px-4">
              <ul className="grid gap-1.5">
                {outside.map((o) => (
                  <li key={`${o.kind}-${o.category}`} className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{categoryLabel(o.category)}</span>
                    <span className="font-mono tabular-nums">
                      {o.kind === 'income' ? '+' : '−'}
                      {fmtRp(o.amount)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">{t('finance.capitalNote')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
