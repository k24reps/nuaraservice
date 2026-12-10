import { describe, expect, it } from 'vitest';
import servicesPageRaw from './ServicesPage.tsx?raw';

// Kartu Rupiah di ringkasan Servis harus lewat canSeeServiceValue (L-88, P34.2). Tes bentuk-sumber:
// merender ServicesPage butuh seluruh aplikasi, sedangkan yang dijaga di sini hanya satu pintu.
describe('ringkasan Servis: Nilai Tiket Lunas hanya untuk Admin dan Pemilik (L-88)', () => {
  it('kartu statPaidValue dibungkus canSeeValue yang berasal dari canSeeServiceValue(role)', () => {
    expect(servicesPageRaw).toMatch(/const canSeeValue = canSeeServiceValue\(role\);/);
    const card = servicesPageRaw.match(/\.\.\.\(canSeeValue\s*\?\s*\[\{[^}]*statPaidValue[^}]*\}\]\s*:\s*\[\]\)/);
    expect(card).not.toBeNull();
  });

  it('statPaidValue tidak muncul di tempat lain tanpa gerbang', () => {
    expect(servicesPageRaw.match(/statPaidValue/g)).toHaveLength(1);
  });
});
