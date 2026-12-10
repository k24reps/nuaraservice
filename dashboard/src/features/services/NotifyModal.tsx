import { useState } from 'react';
import { Copy, Link2, Printer } from 'lucide-react';
import { Button } from '@/components/dens/button';
import { Field, FormMessage } from '@/components/dens/field';
import { FormDialog } from '@/components/dens/form-dialog';
import { Textarea } from '@/components/dens/textarea';
import { WhatsAppIcon } from '@/components/dens/whatsapp-icon';
import {
  waLink,
  interpolate,
  serviceVars,
  resolveWaTemplates,
  WA_TEMPLATE_LABELS,
  withoutTrackLine,
  type WaTemplateKey,
} from '@/lib/business/notify';
import { defaultWaTemplate, visibleWaTemplateKeys } from '@/lib/business/waLog';
import { isHandedUnpaid } from '@/lib/business/services';
import { repository } from '@/data';
import { recordWaSend } from '@/data/waSend';
import { useServicePrint } from './useServicePrint';
import { getReviewUrl, getWaTemplateOverrides } from '@/config/orgConfig';
import { toast } from '@/stores/toast';
import { demoGuard, isCloudMode } from '@/stores/demo';
import { useSessionStore } from '@/stores/session';
import { useResetOnOpen } from '@/hooks/useResetOnOpen';
import type { Service } from '@/data/types';
import { useT } from '@/i18n';

interface NotifyModalProps {
  open: boolean;
  onClose: () => void;
  service: Service | null;
  /** Template yang dipilih saat dibuka (panel tiket baru / sesudah status berubah). */
  initialTemplate?: TemplateKey;
  /** Dibuka sebagai tawaran sesudah status berubah (L-85): ada tombol "Lewati". */
  offer?: boolean;
}

type TemplateKey = WaTemplateKey;

export function NotifyModal({ open, onClose, service, initialTemplate, offer = false }: NotifyModalProps) {
  const t = useT();
  const org = useSessionStore((s) => s.org);
  const me = useSessionStore((s) => s.currentEmployee);
  const { trackCode, trackLink, print: printReceipt, canPrint } = useServicePrint(service);
  const [pickedKey, setPickedKey] = useState<TemplateKey>(initialTemplate ?? 'selesai');
  // Dibuka dari panel tiket baru / serah unit: mulai di template momen itu. Tiket yang diserahkan dengan
  // sisa tagihan mulai di pesan kurang bayarnya, bukan "Selesai" (L-93).
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && initialTemplate) setPickedKey(initialTemplate);
    else if (open && service && isHandedUnpaid(service)) setPickedKey(defaultWaTemplate(service));
  }
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const templates = resolveWaTemplates(getWaTemplateOverrides());
  // "Minta ulasan" hanya bila link ulasan Google sudah diisi Pemilik (PRD F-05.3).
  const hasReviewLink = getReviewUrl() !== '';
  const handedUnpaid = !!service && isHandedUnpaid(service);
  const templateKeys = visibleWaTemplateKeys(Object.keys(templates) as TemplateKey[], hasReviewLink, handedUnpaid);
  // Pilihan yang tak lagi ditawarkan (mis. "Diambil" sesudah tiket jadi kurang bayar) jatuh ke bawaan tiketnya.
  const templateKey: TemplateKey = templateKeys.includes(pickedKey)
    ? pickedKey
    : service
      ? defaultWaTemplate(service)
      : 'selesai';

  // Include finalCost + updatedAt in the memo key so the message regenerates
  // when the cost (or any field) changes after the modal was first opened.
  // Without this, the WA text kept a stale "Rp 0" until a full page refresh.
  // Kode lacak tiba sesudah modal terbuka; pesannya disusun ulang supaya
  // tautannya ikut menjadi `/t/<kode>`.
  const memoKey = service
    ? `${service.id}|${templateKey}|${service.finalCost}|${service.updatedAt}|${trackCode ?? ''}`
    : null;
  useResetOnOpen(open, memoKey, () => {
    // Penyempitan tipe tidak menembus batas callback, jadi diulang di sini.
    // `memoKey` sudah null saat service belum ada, jadi ini praktis tak
    // pernah terpicu — tetapi tetap ditulis agar tipenya jujur.
    if (!service || !org) return;
    const vars = { ...serviceVars(service, org), tautan: trackLink };
    // Tanpa kode lacak tak ada tautan (L-83): baris tautan dibuang, bukan dibiarkan kosong.
    const template = trackLink ? templates[templateKey] : withoutTrackLine(templates[templateKey]);
    setMessage(interpolate(template, vars));
  });

  if (!service || !org) return null;

  // Pesan Diterima adalah pesan yang membawa link lacak dan menghapus penanda "Link belum dikirim"
  // (L-76). Di cloud ia menunggu kode lacak termuat; tanpa itu pesan terkirim tanpa link tetapi
  // tercatat sebagai sudah dikirimi link.
  const linkPending = templateKey === 'diterima' && isCloudMode() && !trackLink;

  // Pencatatan mendahului pembukaan WhatsApp (AFD F-05): bila gagal, WhatsApp tidak dibuka dan staf
  // diberi tahu, supaya penanda "Link belum dikirim" tak hilang tanpa pesan yang benar-benar dikirim.
  const sendWa = async () => {
    if (demoGuard('demo.whatsapp')) return;
    setSending(true);
    setError('');
    try {
      await recordWaSend(repository, service, templateKey, me);
    } catch {
      setError(t('notify.notRecorded'));
      return;
    } finally {
      setSending(false);
    }
    window.open(waLink(service.customerPhone, message), '_blank');
    toast.success(t('notify.waOpening'));
  };

  // WhatsApp tak terbuka: teks lengkap bisa ditempel manual. Menyalin tidak dihitung terkirim.
  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t('notify.messageCopied'));
    } catch {
      toast.error(t('notify.messageCopyFailed'));
    }
  };

  const copyTracking = async () => {
    try {
      await navigator.clipboard.writeText(trackLink);
      toast.success(t('notify.linkCopied'));
    } catch {
      toast.error(t('notify.linkFailed'));
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={interpolate(t('notify.title'), { no: service.serviceNo })}
      footer={
        <>
          {offer && (
            <Button variant="ghost" onClick={onClose}>
              {t('notify.skip')}
            </Button>
          )}
          <Button variant="outline" onClick={printReceipt} disabled={!canPrint}>
            <Printer aria-hidden />
            {t('notify.print')}
          </Button>
          <Button variant="outline" onClick={() => void copyMessage()}>
            <Copy aria-hidden />
            {t('notify.copyMessage')}
          </Button>
          <Button onClick={() => void sendWa()} disabled={sending || linkPending}>
            <WhatsAppIcon className="size-4" />
            {t('notify.sendWa')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('notify.message')}>
          {templateKeys.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={templateKey === k}
              className="min-h-9 flex-auto rounded-full bg-card px-3 text-[13px] font-medium text-foreground ring-1 ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:ring-primary pointer-coarse:min-h-11"
              onClick={() => setPickedKey(k)}
            >
              {WA_TEMPLATE_LABELS[k]}
            </button>
          ))}
        </div>

        {me?.role === 'owner' && !hasReviewLink && (
          <p className="m-0 text-xs text-muted-foreground">{t('notify.reviewMissing')}</p>
        )}
        <FormMessage>{error}</FormMessage>

        <Field label={t('notify.message')}>
          <Textarea
            className="max-h-[50dvh] min-h-48 [field-sizing:fixed]"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={12}
          />
        </Field>

        {linkPending && <p className="m-0 text-xs text-muted-foreground">{t('notify.linkPending')}</p>}
        <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={copyTracking} disabled={!trackLink}>
          <Link2 aria-hidden /> {t('notify.copyLink')}
        </Button>
      </div>
    </FormDialog>
  );
}
