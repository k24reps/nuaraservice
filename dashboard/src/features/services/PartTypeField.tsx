import { Field } from '@/components/dens/field';
import { TextInput } from '@/components/dens/text-input';
import { useT } from '@/i18n';
import { PART_TYPE_MAX } from '@/lib/business/partType';
import { SuggestChips } from './IntakeChips';

/**
 * Kolom "Jenis part" pada form Pembelian Luar (L-102): ketik bebas, dengan chip saran dari pembelian luar
 * sebelumnya dan kategori barang di Stok. Dipakai form di detail tiket dan tab Pembelian Luar di pemilih part.
 */
export function PartTypeField({
  value,
  onChange,
  chips,
}: {
  value: string;
  onChange: (next: string) => void;
  chips: string[];
}) {
  const t = useT();
  return (
    <div>
      <Field label={t('serviceDetail.modalPartType')}>
        <TextInput
          value={value}
          maxLength={PART_TYPE_MAX}
          placeholder={t('serviceDetail.modalPartTypePh')}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <SuggestChips label={t('serviceDetail.modalPartTypeSuggest')} items={chips} onPick={onChange} />
    </div>
  );
}
