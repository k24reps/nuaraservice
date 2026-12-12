import { useState } from 'react';
import { Button } from '@/components/dens/button';
import { Field, FormMessage } from '@/components/dens/field';
import { FormDialog } from '@/components/dens/form-dialog';
import { TextInput } from '@/components/dens/text-input';
import { useResetOnOpen } from '@/hooks/useResetOnOpen';
import { useT } from '@/i18n';
import { ZERO_REASON_MAX, cleanZeroReason } from '@/lib/business/zeroCost';

interface ZeroCostReasonDialogProps {
  open: boolean;
  onCancel: () => void;
  /** Alasan sudah dibersihkan dan tidak kosong. */
  onConfirm: (reason: string) => void;
}

/**
 * Tiket menjadi Lunas dengan biaya final Rp 0 (L-101, P48): alasan tertulis wajib. Menggantikan
 * dialog konfirmasi biasa hanya untuk pelunasan; Selesai Rp 0 tetap konfirmasi. Server (0123)
 * menolak tanpa alasan, jadi dialog ini mencegahnya lebih awal.
 */
export function ZeroCostReasonDialog({ open, onCancel, onConfirm }: ZeroCostReasonDialogProps) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useResetOnOpen(open, 'zero-cost', () => {
    setReason('');
    setError('');
  });

  const submit = () => {
    const why = cleanZeroReason(reason);
    if (!why) return setError(t('serviceStatus.zeroReasonRequired'));
    onConfirm(why);
  };

  return (
    <FormDialog
      open={open}
      onClose={onCancel}
      size="sm"
      title={t('serviceStatus.zeroTitle')}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit}>{t('serviceStatus.zeroOk')}</Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="m-0 text-sm [overflow-wrap:anywhere]">{t('serviceStatus.zeroMsgReason')}</p>
        <FormMessage>{error}</FormMessage>
        <Field label={t('serviceStatus.zeroReason')} invalid={!!error}>
          <TextInput
            value={reason}
            maxLength={ZERO_REASON_MAX}
            placeholder={t('serviceStatus.zeroReasonPh')}
            onChange={(e) => {
              setReason(e.target.value);
              setError('');
            }}
            data-autofocus
          />
        </Field>
      </form>
    </FormDialog>
  );
}
