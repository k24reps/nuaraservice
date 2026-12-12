import type { ScreenLockKind } from '@/data/types';
import { cleanDamageTypes } from '@/lib/business/deviceBrand';

/**
 * Draf form tiket baru (PRD F-01.12, L-75, P18.18, P24 umur 24 jam). Isian bertahan setelah
 * halaman dimuat ulang atau sesi habis lalu masuk lagi, disimpan di browser per toko dan pengguna.
 * Isi kunci layar (password atau pola) sengaja TIDAK ikut: hanya jenisnya. Draf hilang sendiri
 * sesudah 24 jam, dan dihapus begitu tiket tersimpan atau Kosongkan ditekan.
 */
export interface IntakeDraft {
  customerName: string;
  customerPhone: string;
  category: string;
  /** Isian Model (L-99). Namanya tetap `device` agar draf yang sudah tersimpan sebelum L-99 tetap terbaca: tanpa merek, isinya tulisan perangkat utuh. */
  device: string;
  brand: string;
  /** Jenis kerusakan yang ditandai (L-99). */
  damageTypes: string[];
  complaint: string;
  accessories: string;
  technicianId: string;
  estimateCost: string;
  outletId: string;
  deviceSerial: string;
  deviceCondition: string;
  // Jenis saja — isi kunci layar sengaja TIDAK ikut draf.
  lockKind: ScreenLockKind | '';
  /** Jenis tiket Express (L-72). Hanya tiket baru; tak bisa diubah sesudahnya. */
  express: boolean;
}

export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const VERSION = 1;

interface Stored {
  v: number;
  savedAt: number;
  /** Penanda satu form: ikut draf supaya "Coba lagi" sesudah muat ulang tetap tak menggandakan (0112). */
  clientKey: string;
  draft: IntakeDraft;
}

export const draftStorageKey = (orgId: string, userId: string) => `nuara.intake-draft.${orgId}.${userId}`;

const STRING_FIELDS = [
  'customerName',
  'customerPhone',
  'category',
  'device',
  'brand',
  'complaint',
  'accessories',
  'technicianId',
  'estimateCost',
  'outletId',
  'deviceSerial',
  'deviceCondition',
] as const;

const LOCK_KINDS = new Set(['pin', 'pola', 'sandi']);

/** Tulis ke teks simpanan. Hanya kolom yang dikenal yang ikut; kunci layar tak pernah. */
export function serializeDraft(draft: IntakeDraft, clientKey: string, now: number): string {
  const clean = {} as IntakeDraft;
  for (const f of STRING_FIELDS) clean[f] = String(draft[f] ?? '');
  clean.damageTypes = cleanDamageTypes(draft.damageTypes);
  clean.lockKind = draft.lockKind;
  clean.express = !!draft.express;
  const stored: Stored = { v: VERSION, savedAt: now, clientKey, draft: clean };
  return JSON.stringify(stored);
}

/**
 * Baca teks simpanan. null bila kosong, rusak, dari versi lain, lewat 24 jam, atau tanpa penanda;
 * tidak pernah melempar. Nilai bertipe salah jatuh ke kosong, bukan membuat form rusak.
 */
export function parseDraft(raw: string | null, now: number): { draft: IntakeDraft; clientKey: string } | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const s = data as Partial<Stored>;
  if (s.v !== VERSION || typeof s.savedAt !== 'number' || !Number.isFinite(s.savedAt)) return null;
  if (now - s.savedAt > DRAFT_TTL_MS || s.savedAt > now + 60_000) return null;
  if (typeof s.clientKey !== 'string' || s.clientKey.length < 8 || s.clientKey.length > 64) return null;
  if (!s.draft || typeof s.draft !== 'object') return null;
  const d = s.draft as unknown as Record<string, unknown>;
  const draft = {} as IntakeDraft;
  for (const f of STRING_FIELDS) draft[f] = typeof d[f] === 'string' ? (d[f] as string) : '';
  draft.damageTypes = cleanDamageTypes(Array.isArray(d.damageTypes) ? (d.damageTypes as unknown[]).filter((v): v is string => typeof v === 'string') : []);
  draft.lockKind = typeof d.lockKind === 'string' && LOCK_KINDS.has(d.lockKind) ? (d.lockKind as ScreenLockKind) : '';
  draft.express = d.express === true;
  return { draft, clientKey: s.clientKey };
}

/** Penyimpanan browser yang boleh gagal (mode privat, penuh, diblokir): form tetap jalan tanpa draf. */
export function readStoredDraft(orgId: string, userId: string, now: number = Date.now()) {
  try {
    return parseDraft(localStorage.getItem(draftStorageKey(orgId, userId)), now);
  } catch {
    return null;
  }
}

export function writeStoredDraft(orgId: string, userId: string, draft: IntakeDraft, clientKey: string, now: number = Date.now()) {
  try {
    localStorage.setItem(draftStorageKey(orgId, userId), serializeDraft(draft, clientKey, now));
  } catch {
    /* penyimpanan tak tersedia: draf hanya hilang, tiket tak terpengaruh */
  }
}

export function clearStoredDraft(orgId: string, userId: string) {
  try {
    localStorage.removeItem(draftStorageKey(orgId, userId));
  } catch {
    /* sama */
  }
}
