import { describe, expect, it } from 'vitest';
import { FORBIDDEN_MESSAGE, neutralServerMessage } from './serverMessage';

/** L-83: pesan galat server warisan dinetralkan sebelum tampil (lanjutan L-82, CLAUDE.md butir 12). */
describe('neutralServerMessage', () => {
  it('"Outlet di luar penugasan Anda" tak lagi menyapa', () => {
    expect(neutralServerMessage('Outlet di luar penugasan Anda')).toBe('Cabang ini di luar penugasan akun ini.');
    expect(neutralServerMessage('Outlet di luar penugasan Anda.')).toBe('Cabang ini di luar penugasan akun ini.');
  });

  it('pesan SaaS (langganan, paket) diganti pesan satu toko', () => {
    expect(neutralServerMessage('Langganan tidak aktif')).toBe('Toko sedang tidak aktif. Hubungi Pemilik.');
    expect(neutralServerMessage('Paket ini dibatasi 99 wallet. Naik paket untuk menambah kas.')).toBe(
      'Batas jumlah akun kas tercapai (99).',
    );
    expect(neutralServerMessage('Paket ini dibatasi 3 outlet. Naik paket untuk menambah cabang.')).toBe(
      'Batas jumlah cabang tercapai (3).',
    );
    expect(neutralServerMessage('Paket ini hanya untuk 5 pengguna. Naik paket untuk menambah anggota tim.')).toBe(
      'Batas jumlah pengguna tercapai (5).',
    );
  });

  it('pesan lain apa adanya', () => {
    expect(neutralServerMessage('Saldo Kas Laci tidak cukup (tersisa Rp 300.000)')).toBe(
      'Saldo Kas Laci tidak cukup (tersisa Rp 300.000)',
    );
  });

  it('hasil pemetaan tak menyapa', () => {
    for (const m of ['Outlet di luar penugasan Anda', 'Langganan tidak aktif', FORBIDDEN_MESSAGE]) {
      expect(neutralServerMessage(m)).not.toMatch(/\b(Anda|kamu|\w*[a-z]mu)\b/i);
    }
  });
});
