import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { Badge } from '@/components/dens/badge';
import { Button } from '@/components/dens/button';
import { FormDialog } from '@/components/dens/form-dialog';
import { WhatsAppIcon } from '@/components/dens/whatsapp-icon';
import { useSessionStore } from '@/stores/session';
import { fmtRp } from '@/lib/format';
import { useT } from '@/i18n';
import type { Service } from '@/data/types';
import { NotifyModal } from './NotifyModal';
import { useServicePrint } from './useServicePrint';

interface TicketDoneModalProps {
  open: boolean;
  onClose: () => void;
  service: Service | null;
}

/**
 * Momen fisik saat unit dititipkan: dulu hanya ditutup toast, padahal pelanggan
 * masih di depan meja menunggu kertas atau pesan WA. Panel ini menahan momennya:
 * stempel, ringkasan, cetak, kirim WA. Polanya sama dengan panel LUNAS di Kasir.
 * Serah unit tak lagi memakai panel ini: sesudah Diambil, dialog WhatsApp langsung
 * terbuka (L-85).
 */
export function TicketDoneModal({ open, onClose, service }: TicketDoneModalProps) {
  const t = useT();
  const org = useSessionStore((s) => s.org);
  const { print } = useServicePrint(service);
  const navigate = useNavigate();
  const [notifyOpen, setNotifyOpen] = useState(false);
  if (!service) return null;

  return (
    <>
      <FormDialog
        open={open}
        onClose={onClose}
        title={t('ticketDone.intakeTitle')}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                onClose();
                navigate(`/services/${service.id}`);
              }}
            >
              {t('ticketDone.viewTicket')}
            </Button>
            <Button variant="outline" onClick={onClose}>
              {t('common.close')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Dulu cap miring (motif FixMaster); kini lencana dengan teks yang sama. */}
            <Badge variant="info" className="px-3 py-1 text-sm">
              {t('ticketDone.intakeStamp')}
            </Badge>
            <span className="font-mono text-sm font-semibold tracking-wide text-muted-foreground">{service.serviceNo}</span>
          </div>
          <dl className="m-0 grid divide-y divide-border/70 border-y border-border/70">
            {[
              [t('ticketDone.unit'), service.device, ''],
              [t('ticketDone.customer'), service.customerName, ''],
              ...(service.estimateCost > 0
                ? [[t('ticketDone.estimate'), fmtRp(service.estimateCost), 'font-mono tabular-nums']]
                : []),
            ].map(([term, value, cls]) => (
              <div key={term} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <dt className="shrink-0 text-muted-foreground">{term}</dt>
                <dd className={`m-0 min-w-0 text-right font-medium [overflow-wrap:anywhere] ${cls}`}>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">{t('ticketDone.intakeHint')}</p>
          <div className="grid gap-2">
            {org && (
              <Button onClick={print}>
                <Printer aria-hidden />
                {t('ticketDone.printIntake')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setNotifyOpen(true)}>
              <WhatsAppIcon className="size-4" />
              {t('ticketDone.sendWa')}
            </Button>
          </div>
        </div>
      </FormDialog>
      <NotifyModal
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        service={service}
        initialTemplate="diterima"
      />
    </>
  );
}
