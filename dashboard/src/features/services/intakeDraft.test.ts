import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFT_TTL_MS,
  clearStoredDraft,
  draftStorageKey,
  parseDraft,
  readStoredDraft,
  serializeDraft,
  writeStoredDraft,
  type IntakeDraft,
} from './intakeDraft';

const NOW = Date.parse('2026-12-01T10:00:00Z');
const KEY = 'form-0001-abcdef';
const rina: IntakeDraft = {
  customerName: 'Rina',
  customerPhone: '0812 3456 7890',
  category: 'Laptop/PC',
  device: 'ROG G14',
  brand: 'Asus',
  damageTypes: ['Mati total atau black screen', 'Baterai drop'],
  complaint: 'Overheat, mati sendiri',
  accessories: 'Charger',
  technicianId: '',
  estimateCost: '',
  outletId: '',
  deviceSerial: 'SN123',
  deviceCondition: 'Lecet',
  lockKind: 'pin',
  express: false,
};

afterEach(() => localStorage.clear());

describe('draf form tiket baru (F-01.12, L-75)', () => {
  it('bolak-balik mempertahankan isi dan penanda form', () => {
    const back = parseDraft(serializeDraft(rina, KEY, NOW), NOW + 60_000);
    expect(back).toEqual({ draft: rina, clientKey: KEY });
  });

  it('isi kunci layar (password, pola) tidak pernah ikut tersimpan; hanya jenisnya', () => {
    const withSecret = { ...rina, lockSecret: '1234', secret: 'pola-1-2-3' } as unknown as IntakeDraft;
    const raw = serializeDraft(withSecret, KEY, NOW);
    expect(raw).not.toContain('1234');
    expect(raw).not.toContain('pola-1-2-3');
    expect(raw).not.toContain('lockSecret');
    expect(parseDraft(raw, NOW)?.draft.lockKind).toBe('pin');
  });

  it('hilang sendiri sesudah 24 jam; tepat di batas masih dipercaya', () => {
    const raw = serializeDraft(rina, KEY, NOW);
    expect(parseDraft(raw, NOW + DRAFT_TTL_MS)).not.toBeNull();
    expect(parseDraft(raw, NOW + DRAFT_TTL_MS + 1)).toBeNull();
    // Sore hari yang sama: masih ada; besok jam 11: hilang.
    expect(parseDraft(raw, NOW + 5 * 3600_000)).not.toBeNull();
    expect(parseDraft(raw, NOW + 25 * 3600_000)).toBeNull();
  });

  it('rusak, dari versi lain, atau tanpa penanda: null dan tidak melempar', () => {
    expect(parseDraft(null, NOW)).toBeNull();
    expect(parseDraft('', NOW)).toBeNull();
    expect(parseDraft('{bukan json', NOW)).toBeNull();
    expect(parseDraft('"teks"', NOW)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 99, savedAt: NOW, clientKey: KEY, draft: rina }), NOW)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 1, savedAt: NOW, clientKey: 'pendek', draft: rina }), NOW)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 1, savedAt: NOW, draft: rina }), NOW)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 1, savedAt: NOW, clientKey: KEY }), NOW)).toBeNull();
    // Dicap dari masa depan (jam salah): tidak dipercaya.
    expect(parseDraft(serializeDraft(rina, KEY, NOW + 3600_000), NOW)).toBeNull();
  });

  it('kolom bertipe salah jatuh ke kosong, jenis kunci asing jatuh ke kosong', () => {
    const raw = JSON.stringify({
      v: 1,
      savedAt: NOW,
      clientKey: KEY,
      draft: { ...rina, customerName: 123, complaint: null, lockKind: 'hantu', express: 'ya' },
    });
    const back = parseDraft(raw, NOW)?.draft;
    expect(back?.customerName).toBe('');
    expect(back?.complaint).toBe('');
    expect(back?.lockKind).toBe('');
    expect(back?.express).toBe(false);
    expect(back?.device).toBe('ROG G14');
  });

  it('merek dan jenis kerusakan ikut draf (L-99)', () => {
    const back = parseDraft(serializeDraft(rina, KEY, NOW), NOW)?.draft;
    expect(back?.brand).toBe('Asus');
    expect(back?.damageTypes).toEqual(['Mati total atau black screen', 'Baterai drop']);
  });

  it('draf yang disimpan sebelum L-99 (tanpa merek dan jenis kerusakan) tetap terbaca', () => {
    const { brand: _b, damageTypes: _d, ...lama } = rina;
    const raw = JSON.stringify({ v: 1, savedAt: NOW, clientKey: KEY, draft: { ...lama, device: 'Asus ROG G14' } });
    const back = parseDraft(raw, NOW)?.draft;
    expect(back?.device).toBe('Asus ROG G14');
    expect(back?.brand).toBe('');
    expect(back?.damageTypes).toEqual([]);
  });

  it('jenis kerusakan bertipe salah dibuang, kembar dan kosong disaring', () => {
    const raw = JSON.stringify({
      v: 1,
      savedAt: NOW,
      clientKey: KEY,
      draft: { ...rina, damageTypes: ['Baterai drop', 7, null, '  ', 'Baterai drop', 'Keyboard rusak'] },
    });
    expect(parseDraft(raw, NOW)?.draft.damageTypes).toEqual(['Baterai drop', 'Keyboard rusak']);
    const notArray = JSON.stringify({ v: 1, savedAt: NOW, clientKey: KEY, draft: { ...rina, damageTypes: 'Baterai drop' } });
    expect(parseDraft(notArray, NOW)?.draft.damageTypes).toEqual([]);
  });

  it('draf terpisah per toko dan per pengguna; hapus hanya miliknya', () => {
    writeStoredDraft('o1', 'u1', rina, KEY, NOW);
    expect(readStoredDraft('o1', 'u1', NOW)?.draft.customerName).toBe('Rina');
    expect(readStoredDraft('o1', 'u2', NOW)).toBeNull();
    expect(readStoredDraft('o2', 'u1', NOW)).toBeNull();
    expect(draftStorageKey('o1', 'u1')).not.toBe(draftStorageKey('o1', 'u2'));
    clearStoredDraft('o1', 'u2');
    expect(readStoredDraft('o1', 'u1', NOW)).not.toBeNull();
    clearStoredDraft('o1', 'u1');
    expect(readStoredDraft('o1', 'u1', NOW)).toBeNull();
  });

  it('penyimpanan yang melempar (mode privat, penuh) tidak merusak form', () => {
    const boom = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => writeStoredDraft('o1', 'u1', rina, KEY, NOW)).not.toThrow();
    boom.mockRestore();
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(readStoredDraft('o1', 'u1', NOW)).toBeNull();
    get.mockRestore();
  });
});
