import { describe, it, expect, vi } from 'vitest';
import { translate } from './index';
import { id } from './id';
import { en } from './en';

describe('i18n', () => {
  it('translates a key to Indonesian', () => {
    expect(translate('id', 'nav.dashboard')).toBe('Dashboard');
    expect(translate('id', 'status.pengerjaan')).toBe('Pengerjaan');
  });

  it('translates a key to English', () => {
    expect(translate('en', 'nav.services')).toBe('Services');
    expect(translate('en', 'status.pengerjaan')).toBe('In Progress');
  });

  it('en dictionary has exactly the same keys as id (parity)', () => {
    const idKeys = Object.keys(id).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(idKeys);
  });

  it('has no empty translations in either dictionary', () => {
    for (const [k, v] of Object.entries(id)) {
      expect(v, `id.${k}`).not.toBe('');
    }
    for (const [k, v] of Object.entries(en)) {
      expect(v, `en.${k}`).not.toBe('');
    }
  });
});

describe('registry kamus', () => {
  it('Inggris tidak dimuat sampai diminta; Indonesia ada setelah titik masuk mendaftarkannya', async () => {
    vi.resetModules();
    const registry = await import('./registry');
    // Registri tak mengimpor kamus sendiri (L-91): sebelum didaftarkan, tak ada bahasa yang dimuat.
    expect(registry.isLanguageLoaded('id')).toBe(false);
    registry.registerBase(id);
    expect(registry.isLanguageLoaded('id')).toBe(true);
    expect(registry.isLanguageLoaded('en')).toBe(false);
    expect(registry.dictionary('en')).toBeUndefined();

    await registry.loadLanguage('en');
    expect(registry.isLanguageLoaded('en')).toBe(true);
    expect(registry.dictionary('en')?.['nav.dashboard']).toBe(en['nav.dashboard']);
  });
});

describe('kamus lacak (L-91)', () => {
  it('semua kunci kamus lacak ada di kamus penuh dengan teks yang sama dan di kamus Inggris', async () => {
    const { idTrack } = await import('./idTrack');
    const keys = Object.keys(idTrack);
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) {
      expect(id[k as keyof typeof id], `id.${k}`).toBe(idTrack[k as keyof typeof idTrack]);
      expect(en[k as keyof typeof en], `en.${k}`).toBeTruthy();
    }
  });

  it('kamus lacak berisi semua kunci tracking.*, statusLabel.*, dan pasal S&K yang dipakai halaman lacak', async () => {
    const { idTrack } = await import('./idTrack');
    const track = new Set(Object.keys(idTrack));
    for (const k of Object.keys(id)) {
      if (k.startsWith('tracking.') || k.startsWith('statusLabel.')) expect(track.has(k), k).toBe(true);
      if (k.startsWith('terms.') && !k.startsWith('terms.settings.')) expect(track.has(k), k).toBe(true);
    }
    // Teks pengaturan S&K milik layar staf, bukan pelanggan.
    expect([...track].some((k) => k.startsWith('terms.settings.'))).toBe(false);
  });

  it('translate memakai kamus lacak saja bila hanya itu yang didaftarkan, dan kunci lain tampil sebagai kuncinya', async () => {
    vi.resetModules();
    const registry = await import('./registry');
    const { idTrack } = await import('./idTrack');
    registry.registerBase(idTrack);
    const { translate } = await import('./index');
    expect(translate('id', 'tracking.track')).toBe(id['tracking.track']);
    expect(translate('id', 'common.save')).toBe('common.save');
  });
});
