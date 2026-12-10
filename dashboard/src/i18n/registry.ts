import type { Dictionary, TranslationKey } from './id';
import type { Language } from '@/stores/settings';

/**
 * Kamus yang sudah dimuat. Registri ini TIDAK mengimpor kamus Indonesia: titik masuk yang memakainya
 * mendaftarkan kamus dasarnya sendiri lewat `registerBase` (L-91). Dashboard mendaftarkan kamus penuh
 * (`./full`), host lacak hanya kamus lacak (`./trackBase`); kalau registri mengimpor `id.ts`, pelanggan
 * yang membuka link lacak ikut mengunduh ±34 kB gzip teks dashboard.
 *
 * Kamus Indonesia adalah bahasa produk dan cadangan setiap kunci. Inggris dimuat saat dipilih, supaya
 * ±38 KB gzip tidak ikut di jalur kritis setiap pengunjung landing (bahasa runtime saat ini dikunci ke
 * `id`, lihat getInitialLang di stores/settings).
 */
type Words = Readonly<Partial<Record<TranslationKey, string>>>;

const loaded: Partial<Record<Language, Words>> = {};

/** Mendaftarkan kamus Indonesia milik titik masuk (penuh untuk dashboard, kecil untuk host lacak). */
export function registerBase(words: Words): void {
  loaded.id = words;
}

export function dictionary(lang: Language): Words | undefined {
  return loaded[lang];
}

export function isLanguageLoaded(lang: Language): boolean {
  return loaded[lang] !== undefined;
}

export async function loadLanguage(lang: Language): Promise<void> {
  if (loaded[lang]) return;
  if (lang === 'en') loaded.en = (await import('./en')).en satisfies Dictionary;
}
