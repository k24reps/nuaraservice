import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/*
 * Chip pilihan di form tiket baru (L-99). Bentuknya satu keluarga dengan chip pilihan cepat di
 * ServiceModal (garis putus-putus, ukuran sama); yang dipilih memakai tanda terpilih FilterChips
 * (`aria-pressed:bg-primary`), jadi tak ada gaya baru yang perlu dihafal.
 */
const chip =
  'inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-border bg-surface px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:border-solid hover:border-primary/40 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 [&_svg]:size-3';

/** Saran merek: ketuk untuk memakai (mengganti isian Merek). */
export function SuggestChips({
  label,
  items,
  onPick,
}: {
  label: string;
  items: string[];
  onPick: (value: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <span className="w-full text-xs text-muted-foreground">{label}</span>
      {items.map((item) => (
        <button type="button" key={item} className={chip} onClick={() => onPick(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}

/** Pilihan jenis kerusakan: boleh lebih dari satu, tiap chip menyatakan terpilih lewat `aria-pressed`. */
export function ToggleChips({
  label,
  hint,
  items,
  selected,
  onToggle,
}: {
  label: string;
  hint: string;
  items: string[];
  selected: readonly string[];
  onToggle: (value: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      <span className="w-full text-sm font-medium text-foreground">
        {label} <span className="text-xs font-normal text-muted-foreground">{hint}</span>
      </span>
      {items.map((item) => {
        const on = selected.includes(item);
        return (
          <button
            type="button"
            key={item}
            aria-pressed={on}
            className={cn(
              chip,
              on &&
                'border-solid border-primary bg-primary text-primary-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground',
            )}
            onClick={() => onToggle(item)}
          >
            {on && <Check aria-hidden />}
            {item}
          </button>
        );
      })}
    </div>
  );
}
