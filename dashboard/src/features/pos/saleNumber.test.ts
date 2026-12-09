import { describe, expect, it } from 'vitest';
import posPageRaw from './PosPage.tsx?raw';
import receiptSampleRaw from '../settings/receiptSample.ts?raw';

// Tes bentuk-sumber (L-87, P33.4): Kasir harus memberi nomor lewat nextSaleNo (awalan JL).
// Awalan lama ditulis langsung di dua tempat; kalau salah satunya kembali ke INV, nota baru
// bernomor campuran dan pratinjau nomor di layar berbeda dari nomor yang disimpan.
describe('nomor nota penjualan di Kasir (L-87)', () => {
  it('pratinjau nomor dan penyimpanan sama-sama memakai nextSaleNo', () => {
    const calls = posPageRaw.match(/nextSaleNo\(/g) ?? [];
    expect(calls).toHaveLength(2);
  });

  it('tidak ada awalan INV yang ditulis langsung di Kasir', () => {
    expect(posPageRaw).not.toMatch(/nextDocNumber\(\s*'INV'/);
    expect(posPageRaw).not.toMatch(/['"]INV['"]/);
  });

  it('contoh nota di Pengaturan memakai format JL', () => {
    expect(receiptSampleRaw).toContain("saleNo: 'JL-0000'");
    expect(receiptSampleRaw).not.toContain("saleNo: 'INV-");
  });
});
