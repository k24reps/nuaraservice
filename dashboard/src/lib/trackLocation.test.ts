import { describe, expect, it } from 'vitest';
import { trackCodeFromPath } from './trackLocation';

/**
 * L-91: pembacaan alamat menggantikan rute react-router lama (`/t/:code`, `/:code`, `*`). Bentuknya
 * harus sama persis, karena alamat QR di nota yang sudah tercetak tak bisa diganti.
 */
describe('trackCodeFromPath', () => {
  it('alamat QR nota di host lacak: /<kode>', () => {
    expect(trackCodeFromPath('/7K3M9QXR2D')).toBe('7K3M9QXR2D');
  });

  it('link lama dan host aplikasi: /t/<kode>', () => {
    expect(trackCodeFromPath('/t/7K3M9QXR2D')).toBe('7K3M9QXR2D');
  });

  it('garis miring penutup diabaikan', () => {
    expect(trackCodeFromPath('/7K3M9QXR2D/')).toBe('7K3M9QXR2D');
    expect(trackCodeFromPath('/t/7K3M9QXR2D/')).toBe('7K3M9QXR2D');
  });

  it('"/t" sendirian adalah kode "t" (sama dengan rute lama /:code)', () => {
    expect(trackCodeFromPath('/t')).toBe('t');
  });

  it('alamat tanpa kode atau berbentuk lain tak punya kode: dijawab server sebagai link tidak aktif', () => {
    expect(trackCodeFromPath('/')).toBeUndefined();
    expect(trackCodeFromPath('')).toBeUndefined();
    expect(trackCodeFromPath('/masuk/abc')).toBeUndefined();
    expect(trackCodeFromPath('/a/b/c')).toBeUndefined();
  });

  it('karakter ter-encode diterjemahkan; encode rusak dibiarkan apa adanya', () => {
    expect(trackCodeFromPath('/AB%20CD')).toBe('AB CD');
    expect(trackCodeFromPath('/AB%ZZ')).toBe('AB%ZZ');
  });
});
