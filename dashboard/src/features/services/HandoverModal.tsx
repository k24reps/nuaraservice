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
import { interpolate, type WaTemplateKey } from '@/lib/business/notify';
import { PICKUP_NOTE, discountOf, handoverDue } from '@/lib/business/services';
import { WA_OFFER_AFTER_HANDOVER } from '@/lib/business/waLog';
import { fmtRp } from '@/lib/format';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';

interface HandoverModalProps {
  open: boolean;
  onClose: () => void;
  service: Service;
  /** Dipanggil sesudah serah tersimpan: membuka tawaran WhatsApp dengan pesan kurang bayar (L-93). */
  onOfferWa?: (template: WaTemplateKey) => void;
}

/**
 * Serah unit tiket Selesai yang masih punya sisa tagihan (F-07.5, L-74b, P23.4): Admin atau
 * Pemilik langsung menyerahkan dengan alasan wajib, tanpa antre izin. Server (0111) menolak
 * tanpa alasan. Menulis dua entri riwayat: tanda ambil biasa (tampil di halaman lacak, seperti
 * serah lainnya) dan satu entri internal berisi alasan. Sesudahnya dialog WhatsApp ditawarkan dengan
 * pesan kurang bayar (L-93), bukan "Diambil" yang menyatakan lunas.
 */
export function HandoverModal({ open, onClose, service, onOfferWa }: HandoverModalProps) {
  const t = useT();
  const me = useSessionStore((s) => s.currentEmployee);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useResetOnOpen(open, service.id, () => {
    setReason('');
    setError('');
  });

  const due = handoverDue(service);

  const apply = async () => {
    const why = reason.trim();
    if (!why) return setError(t('handover.reasonRequired'));
    setBusy(true);
    setError('');
    try {
      const now = new Date().toISOString();
      // Modal bisa lama terbuka: tiket yang sudah berubah di perangkat lain tak diserahkan dari salinan basi.
      const fresh = (await repository.get('services', service.id)) ?? service;
      if (
        fresh.status !== 'selesai' ||
        fresh.pickedUp ||
        handoverDue(fresh) !== due ||
        fresh.finalCost !== service.finalCost ||
        discountOf(fresh) !== discountOf(service)
      ) {
        throw new Error(t('serviceStatus.staleTicket'));
      }
      const by = { by: me?.id ?? '', byName: me?.name ?? '' };
      await repository.patch('services', service.id, {
        pickedUp: true,
        pickedUpAt: now,
        updatedAt: now,
        history: [
          ...(fresh.history ?? []),
          { at: now, status: 'edit', ...by, note: PICKUP_NOTE, internal: false },
          {
            at: now,
            status: 'edit',
            ...by,
            note: interpolate(t('handover.historyNote'), { amount: fmtRp(due), reason: why }),
            // Internal: tidak tampil di halaman lacak pelanggan.
            internal: true,
            reason: why,
          },
        ],
      });
      toast.success(t('services.pickedToast'));
      onClose();
      onOfferWa?.(WA_OFFER_AFTER_HANDOVER);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('handover.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t('handover.title')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void apply()} disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {t('handover.confirm')}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <p className="m-0 text-sm [overflow-wrap:anywhere]">
          {interpolate(t('handover.body'), { no: service.serviceNo, amount: fmtRp(due) })}
        </p>
        <FormMessage>{error}</FormMessage>
        <Field label={t('handover.reason')} invalid={!!error && !reason.trim()}>
          <TextInput
            value={reason}
            maxLength={200}
            placeholder={t('handover.reasonPh')}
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
