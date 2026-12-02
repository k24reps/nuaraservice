import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/dens/button';
import { Field, FormMessage } from '@/components/dens/field';
import { FormDialog } from '@/components/dens/form-dialog';
import { TextInput } from '@/components/dens/text-input';
import { repository } from '@/data';
import { saveServiceParts } from '@/data/serviceParts';
import type { Service, ServiceHistoryEntry } from '@/data/types';
import { useResetOnOpen } from '@/hooks/useResetOnOpen';
import { useT } from '@/i18n';
import { logActivity } from '@/lib/activity';
import { interpolate } from '@/lib/business/notify';
import { computeStockDeduction, discountOf, stepBackClearsDecision, stepBackTarget } from '@/lib/business/services';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';

interface StepBackModalProps {
  open: boolean;
  onClose: () => void;
  service: Service;
  /** Riwayat tiket: menentukan tahap sebelumnya yang pernah dilalui. */
  history: readonly ServiceHistoryEntry[];
  onDone?: () => void;
}

/**
 * Mundur tahap satu langkah oleh Admin atau Pemilik (F-02.4, L-72b, P21). Alasan
 * wajib dan masuk riwayat internal; server (0108) menolak mundur tanpa alasan,
 * lebih dari satu langkah, oleh Teknisi, atau pada unit yang sudah diambil.
 */
export function StepBackModal({ open, onClose, service, history, onDone }: StepBackModalProps) {
  const t = useT();
  const me = useSessionStore((s) => s.currentEmployee);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useResetOnOpen(open, service.id, () => {
    setReason('');
    setError('');
  });

  // Riwayat belum termuat (daftar kosong): tahap sebelumnya belum bisa ditentukan. Setiap tiket punya entri Diterima.
  const target = history.length > 0 ? stepBackTarget(service, me?.role, history) : null;
  if (!target) return null;
  const clearsDecision = stepBackClearsDecision(service, target);
  const fromSelesai = service.status === 'selesai';
  const label = (s: string) => t(`statusLabel.${s}` as `statusLabel.${typeof service.status}`);

  const apply = async () => {
    const why = reason.trim();
    if (!why) return setError(t('stepBack.reasonRequired'));
    setBusy(true);
    setError('');
    try {
      const now = new Date().toISOString();
      // Modal bisa lama terbuka: tiket yang sudah bergeser di perangkat lain tak dimundurkan dari salinan basi.
      const fresh = (await repository.get('services', service.id)) ?? service;
      // Tujuan dihitung ulang dari riwayat terbaru: itu yang dipegang server (0108).
      if (fresh.status !== service.status || stepBackTarget(fresh, me?.role, fresh.history ?? []) !== target) {
        throw new Error(t('serviceStatus.staleTicket'));
      }

      // Baris lama yang belum dipotong: stok dan tanda `deducted` ditulis bersama (0064), seperti saat masuk Pengerjaan.
      const { deductions, updated } = computeStockDeduction(fresh.spareparts, target);
      if (deductions.length) await saveServiceParts(fresh, updated);
      const parts = fromSelesai
        ? updated.map(({ warrantyDays: _days, warrantyUntil: _until, ...sp }) => sp)
        : updated;

      await repository.patch('services', service.id, {
        status: target,
        updatedAt: now,
        // Garansi dan diskon ditetapkan saat Selesai; mundur dari sana menghapusnya (0110 menghapus diskon juga).
        ...(fromSelesai
          ? {
              warrantyServiceUntil: null,
              warrantyPartsUntil: null,
              spareparts: parts,
              discount: 0,
              discountBy: null,
              discountByName: '',
              discountAt: null,
              // Tanggal Selesai diisi ulang saat diselesaikan lagi. Adapter lokal: kunci dikosongkan; cloud tak
              // mengirim undefined, server yang mengosongkannya (0118).
              completedAt: undefined,
            }
          : {}),
        // Server menghapusnya juga (0108); dikirim agar adapter lokal sama.
        ...(clearsDecision
          ? { estimateDecision: null, estimateDecidedAt: null, estimateDecidedBy: null, estimateDecidedByName: '' }
          : {}),
        history: [
          ...(fresh.history ?? []),
          {
            at: now,
            status: target,
            by: me?.id ?? '',
            byName: me?.name ?? '',
            note: interpolate(t('stepBack.historyNote'), { from: label(service.status), to: label(target), reason: why }),
            // Internal: tidak tampil di halaman lacak pelanggan.
            internal: true,
            reason: why,
          },
        ],
      });
      logActivity({
        action: 'service.status',
        entityType: 'service',
        entityId: service.id,
        entityLabel: service.serviceNo,
        meta: { from: service.status, to: target, stepBack: true },
      });
      toast.success(interpolate(t('stepBack.done'), { to: label(target) }));
      onDone?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('stepBack.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={interpolate(t('stepBack.title'), { to: label(target) })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void apply()} disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {t('stepBack.confirm')}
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
          {interpolate(t('stepBack.body'), { no: service.serviceNo, from: label(service.status), to: label(target) })}
        </p>
        {clearsDecision && <p className="m-0 text-sm text-muted-foreground">{t('stepBack.clearsDecision')}</p>}
        {fromSelesai && <p className="m-0 text-sm text-muted-foreground">{t('stepBack.clearsWarranty')}</p>}
        {fromSelesai && discountOf(service) > 0 && (
          <p className="m-0 text-sm text-muted-foreground">{t('stepBack.clearsDiscount')}</p>
        )}
        <FormMessage>{error}</FormMessage>
        <Field label={t('stepBack.reason')} invalid={!!error && !reason.trim()}>
          <TextInput
            value={reason}
            maxLength={200}
            placeholder={t('stepBack.reasonPh')}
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
