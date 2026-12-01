import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/dens/button';
import { Field, FormMessage } from '@/components/dens/field';
import { FormDialog } from '@/components/dens/form-dialog';
import { TextInput } from '@/components/dens/text-input';
import { repository } from '@/data';
import type { Service } from '@/data/types';
import { useResetOnOpen } from '@/hooks/useResetOnOpen';
import { useT } from '@/i18n';
import { interpolate } from '@/lib/business/notify';
import { discountError, discountLimit, discountOf, netCost, outstandingBalance } from '@/lib/business/services';
import { fmtRp, fmtRpInput, parseRpInput } from '@/lib/format';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';

interface DiscountModalProps {
  open: boolean;
  onClose: () => void;
  service: Service;
}

/**
 * Diskon servis (F-07.2, L-74, P23): Admin atau Pemilik, selama tiket Selesai, tanpa alasan,
 * paling besar sisa tagihan. Server (0110) menegakkan yang sama dan menetapkan siapa dan
 * kapan; yang dikirim dari sini hanya nominal dan satu catatan riwayat internal.
 */
export function DiscountModal({ open, onClose, service }: DiscountModalProps) {
  const t = useT();
  const me = useSessionStore((s) => s.currentEmployee);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = discountOf(service);

  useResetOnOpen(open, service.id, () => {
    setText(current > 0 ? fmtRpInput(String(current)) : '');
    setError('');
  });

  const limit = discountLimit(service);
  const amount = text.trim() === '' ? 0 : parseRpInput(text);
  const preview = { ...service, discount: Number.isFinite(amount) ? amount : 0 };
  const invalid = discountError(amount, limit);

  const save = async (value: number) => {
    const bad = discountError(value, limit);
    if (bad) return setError(interpolate(t(bad), { amount: fmtRp(limit) }));
    if (value === current) return onClose();
    setBusy(true);
    setError('');
    try {
      const now = new Date().toISOString();
      // Modal bisa lama terbuka: tiket yang sudah berubah di perangkat lain tak diberi diskon dari salinan basi.
      const fresh = (await repository.get('services', service.id)) ?? service;
      if (
        fresh.status !== 'selesai' ||
        fresh.finalCost !== service.finalCost ||
        fresh.downPayment !== service.downPayment ||
        discountOf(fresh) !== current
      ) {
        throw new Error(t('serviceStatus.staleTicket'));
      }
      await repository.patch('services', service.id, {
        discount: value,
        // Server menimpa stempel ini (0110); dikirim agar adapter lokal sama.
        discountBy: value > 0 ? (me?.id ?? null) : null,
        discountByName: value > 0 ? (me?.name ?? '') : '',
        discountAt: value > 0 ? now : null,
        updatedAt: now,
        history: [
          ...(fresh.history ?? []),
          {
            at: now,
            status: 'edit',
            by: me?.id ?? '',
            byName: me?.name ?? '',
            note:
              value > 0
                ? interpolate(t('discount.historySet'), { amount: fmtRp(value), name: me?.name ?? '' })
                : interpolate(t('discount.historyRemoved'), { amount: fmtRp(current) }),
            // Internal: tidak tampil di halaman lacak pelanggan.
            internal: true,
          },
        ],
      });
      toast.success(t(value > 0 ? 'discount.saved' : 'discount.removed'));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('discount.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t('discount.title')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {current > 0 && (
            <Button variant="outline" disabled={busy} onClick={() => void save(0)}>
              {t('discount.remove')}
            </Button>
          )}
          <Button onClick={() => void save(amount)} disabled={busy || invalid !== null}>
            {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {t('discount.save')}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) void save(amount);
        }}
      >
        <p className="m-0 text-sm [overflow-wrap:anywhere]">
          {interpolate(t('discount.body'), {
            cost: fmtRp(service.finalCost),
            dp: fmtRp(service.downPayment),
            max: fmtRp(limit),
          })}
        </p>
        <FormMessage>{error}</FormMessage>
        <Field
          label={t('discount.field')}
          invalid={invalid !== null || !!error}
          error={invalid ? interpolate(t(invalid), { amount: fmtRp(limit) }) : undefined}
        >
          <TextInput
            inputMode="numeric"
            value={text}
            placeholder="0"
            onChange={(e) => {
              setText(fmtRpInput(e.target.value));
              setError('');
            }}
            data-autofocus
          />
        </Field>
        <p className="m-0 font-mono text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {interpolate(t('discount.preview'), {
            bill: fmtRp(netCost(preview)),
            remaining: fmtRp(outstandingBalance(preview)),
          })}
        </p>
      </form>
    </FormDialog>
  );
}
