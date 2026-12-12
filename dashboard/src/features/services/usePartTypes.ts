import { useMemo } from 'react';
import { useCollection } from '@/hooks/useCollection';
import { canonicalPartType, knownPartTypes, partTypeSuggestions } from '@/lib/business/partType';

/**
 * Saran dan ejaan baku jenis part untuk form Pembelian Luar (L-102). Tiket dan Stok baru dimuat saat
 * `enabled` (form terbuka): detail tiket selalu terpasang, dan membaca seluruh tabel tiket hanya untuk
 * saran bukan harga yang pantas dibayar tiap halaman.
 */
export function usePartTypes(enabled: boolean, term: string) {
  const { data: services } = useCollection('services', { enabled });
  const { data: inventory } = useCollection('inventory', { enabled });
  const categories = useMemo(() => inventory.map((i) => i.category), [inventory]);
  const chips = useMemo(() => partTypeSuggestions(services, categories, term), [services, categories, term]);
  const known = useMemo(() => knownPartTypes(services, categories), [services, categories]);
  return { chips, canonical: (input: string) => canonicalPartType(input, known) };
}
