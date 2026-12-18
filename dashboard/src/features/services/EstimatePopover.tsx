import { useState, type ReactElement } from 'react';
import { Button } from '@/components/dens/button';
import { Field } from '@/components/dens/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/dens/popover';
import { TextInput } from '@/components/dens/text-input';
import { fmtRpInput, parseRpInput } from '@/lib/format';
import { useT } from '@/i18n';
import { toast } from '@/stores/toast';

interface EstimatePopoverProps {
  /** Tombol "Ajukan estimasi" di bilah aksi; popover terbuka dari situ. */
  children: ReactElement;
  busy: boolean;
  onSubmit: (cost: number) => void;
}

/**
 * Kotak kecil untuk tiket yang estimasinya masih kosong (L-108, PRD F-03.8): angka diisi di tempat,
 * bukan lewat dialog Ubah Status. Tiket yang sudah punya estimasi tidak memakainya.
 */
export function EstimatePopover({ children, busy, onSubmit }: EstimatePopoverProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');

  const submit = () => {
    const cost = parseRpInput(value);
    if (cost <= 0) return toast.warning(t('serviceQuick.estimateRequired'));
    setOpen(false);
    onSubmit(cost);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setValue('');
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="top" align="end" collisionPadding={12} data-nu>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label={t('serviceQuick.estimateLabel')}>
            <TextInput
              capitalize="none"
              className="font-mono tabular-nums"
              value={value}
              onChange={(e) => setValue(fmtRpInput(e.target.value))}
              placeholder="0"
              inputMode="numeric"
            />
          </Field>
          <Button type="submit" disabled={busy}>
            {t('serviceQuick.estimateSubmit')}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
