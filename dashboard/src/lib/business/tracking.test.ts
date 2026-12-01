import { describe, it, expect } from 'vitest';
import {
  nextStepFor,
  normalizeTrackCode,
  publicTrackHistory,
  relativeSince,
  routeUrl,
  trackLinkActive,
  workshopPoint,
} from './tracking';
import { PICKUP_NOTE, UNPICK_NOTE } from './services';
import type { Service } from '@/data/types';
import { translate, type TranslationKey } from '@/i18n';

// Kalimat tinggal di kamus; uji membacanya dalam bahasa Indonesia.
const t = (k: TranslationKey) => translate('id', k);
const text = (status: string, pickedUp: boolean) => t(nextStepFor(status, pickedUp).textKey);

describe('nextStepFor', () => {
  // Cacat aslinya: halaman menyuruh datang ke toko untuk unit yang sudah
  // dibawa pulang, karena `pickedUp` diambil dari server lalu diabaikan.
  it('unit yang sudah diambil tidak lagi disuruh datang ke toko', () => {
    const step = nextStepFor('selesai', true);
    expect(step.tone).toBe('done');
    expect(text('selesai', true)).not.toMatch(/diambil di toko/);
  });

  it('selesai dan lunas sama-sama mengajak mengambil unit', () => {
    for (const s of ['selesai', 'lunas']) {
      const step = nextStepFor(s, false);
      expect(step.tone).toBe('action');
      expect(text(s, false)).toMatch(/siap diambil/);
    }
  });

  it('konfirmasi dan batal menuntut pelanggan bergerak', () => {
    expect(nextStepFor('konfirmasi', false).tone).toBe('action');
    expect(nextStepFor('batal', false).tone).toBe('action');
  });

  it('status dalam proses justru menenangkan', () => {
    for (const s of ['diterima', 'diagnosa', 'pengerjaan', 'tunggu']) {
      const step = nextStepFor(s, false);
      expect(step.tone).toBe('wait');
      expect(text(s, false)).toMatch(/tidak ada yang perlu kamu lakukan/i);
    }
  });

  it('status tak dikenal tidak pernah kosong', () => {
    expect(text('entah-apa', false).length).toBeGreaterThan(10);
  });
});

describe('relativeSince', () => {
  const now = Date.parse('2026-09-02T12:00:00.000Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('membaca rentang menit, jam, dan hari', () => {
    expect(relativeSince(ago(30_000), t, now)).toBe('baru saja');
    expect(relativeSince(ago(5 * 60_000), t, now)).toBe('5 menit lalu');
    expect(relativeSince(ago(3 * 3_600_000), t, now)).toBe('3 jam lalu');
    expect(relativeSince(ago(26 * 3_600_000), t, now)).toBe('kemarin');
    expect(relativeSince(ago(3 * 86_400_000), t, now)).toBe('3 hari lalu');
  });

  // Di atas 7 hari, tanggal absolut di timeline sudah lebih informatif.
  it('menyerah di atas seminggu dan pada tanggal rusak', () => {
    expect(relativeSince(ago(9 * 86_400_000), t, now)).toBeNull();
    expect(relativeSince('bukan-tanggal', t, now)).toBeNull();
  });

  // Jam HP pelanggan sering lebih lambat dari server.
  it('waktu di masa depan tetap dibaca sebagai baru', () => {
    expect(relativeSince(new Date(now + 60_000).toISOString(), t, now)).toBe('baru saja');
  });
});

describe('normalizeTrackCode', () => {
  it('menerima kode baku apa adanya', () => {
    expect(normalizeTrackCode('7K3M9QXR2D')).toBe('7K3M9QXR2D');
  });

  // Pelanggan mengetik dari kertas: huruf kecil, spasi, dan tanda hubung
  // tetap menemukan tiketnya.
  it('huruf kecil, spasi, dan tanda hubung dirapikan', () => {
    expect(normalizeTrackCode(' 7k3m9-qxr2d ')).toBe('7K3M9QXR2D');
    expect(normalizeTrackCode('7K3M 9QXR 2D')).toBe('7K3M9QXR2D');
  });

  // Di kertas termal yang pudar O/0 dan I/L/1 tertukar; alfabetnya tak memakai
  // I, L, O, jadi ketiganya dibaca sebagai angka.
  it('O dibaca 0, I dan L dibaca 1', () => {
    expect(normalizeTrackCode('OK3M9QXR2D')).toBe('0K3M9QXR2D');
    expect(normalizeTrackCode('IK3M9QXRLD')).toBe('1K3M9QXR1D');
  });

  it('panjang atau huruf yang salah bukan kode', () => {
    expect(normalizeTrackCode('')).toBeNull();
    expect(normalizeTrackCode('7K3M9QXR2')).toBeNull();
    expect(normalizeTrackCode('7K3M9QXR2DA')).toBeNull();
    // U tidak ada di Crockford base32.
    expect(normalizeTrackCode('7K3M9QXR2U')).toBeNull();
    expect(normalizeTrackCode('FM-0001')).toBeNull();
    expect(normalizeTrackCode('7K3M9QXR2/')).toBeNull();
  });
});

describe('nextStepFor: tiket batal yang unitnya sudah di tangan pelanggan (L-77)', () => {
  it('dikembalikan, bukan diambil', () => {
    expect(nextStepFor('batal', true)).toEqual({ tone: 'done', textKey: 'tracking.next.returned' });
    expect(text('batal', true)).toMatch(/dikembalikan/);
    expect(text('selesai', true)).toMatch(/diambil/);
  });
});

describe('publicTrackHistory (L-77, P27.1)', () => {
  const at = '2026-12-03T05:20:00.000Z';
  it('hanya tahap dan waktu: catatan, nama staf, alasan batal, biaya cek, dan DP tidak lolos', () => {
    const out = publicTrackHistory([
      { status: 'diterima', at, note: 'Unit diterima', terms: { version: '2026-01-01' } },
      { status: 'selesai', at, note: 'Ganti SSD 256GB, install ulang Windows' },
      { status: 'batal', at, note: 'Pelanggan tidak jadi, biaya cek Rp50.000 ditahan', byName: 'Sari', refund: 50000 } as never,
    ]);
    expect(out).toEqual([
      { status: 'diterima', at, terms: { version: '2026-01-01' } },
      { status: 'selesai', at },
      { status: 'batal', at },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/SSD|biaya cek|Sari|50000|refund/);
  });

  it('entri internal dan "Diperbarui" tanpa arti dibuang; penanda ambil dan batal-ambil tetap membawa catatannya', () => {
    const out = publicTrackHistory([
      { status: 'edit', at, note: 'Klaim garansi dibuka -> NS-0099' },
      { status: 'edit', at, note: 'Dimundurkan dari selesai ke pengerjaan: salah tahap', internal: true },
      { status: 'edit', at, note: PICKUP_NOTE },
      { status: 'edit', at, note: UNPICK_NOTE },
      { status: 'pengerjaan', at, note: 'Pesan WA', internal: true },
    ]);
    expect(out).toEqual([
      { status: 'edit', at, note: PICKUP_NOTE },
      { status: 'edit', at, note: UNPICK_NOTE },
    ]);
  });
});

describe('trackLinkActive: cermin track_public_row (0114, G-24, P27.3)', () => {
  // Siang 12.00 WIB = 05.00 UTC, jauh dari pergantian hari.
  const now = new Date('2026-12-31T05:00:00.000Z');
  const dayAt = (ymd: string) => ymd + 'T05:00:00.000Z';
  const ago = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
  const base = {
    status: 'selesai',
    pickedUp: false,
    pickedUpAt: null,
    updatedAt: dayAt(ago(200)),
    history: [],
    warrantyServiceUntil: null,
    warrantyPartsUntil: null,
    spareparts: [],
  } as unknown as Service;
  const taken = (n: number, extra: Partial<Service> = {}): Service =>
    ({ ...base, pickedUp: true, pickedUpAt: dayAt(ago(n)), ...extra }) as Service;
  const active = (s: Service) => trackLinkActive(s, now);

  it('belum Diambil: aktif walau tiketnya lama', () => {
    expect(active(base)).toBe(true);
    expect(active({ ...base, status: 'diagnosa' } as Service)).toBe(true);
  });

  it('Diambil tanpa garansi: hari ke-30 masih aktif, hari ke-31 tidak', () => {
    expect(active(taken(29))).toBe(true);
    expect(active(taken(30))).toBe(true);
    expect(active(taken(31))).toBe(false);
  });

  it('garansi terpanjang (jasa, sparepart, atau satu part) + 30 hari', () => {
    expect(active(taken(100, { warrantyServiceUntil: ago(20) }))).toBe(true);
    expect(active(taken(100, { warrantyServiceUntil: ago(50), warrantyPartsUntil: ago(31) }))).toBe(false);
    expect(
      active(taken(100, { warrantyServiceUntil: ago(50), spareparts: [{ name: 'LCD', warrantyUntil: ago(5) }] as never })),
    ).toBe(true);
    expect(active(taken(100, { spareparts: [{ name: 'Baterai', warrantyUntil: ago(31) }] as never }))).toBe(false);
  });

  it('garansi sudah habis sebelum Diambil: 30 hari dihitung dari Diambil (pilihan Pemilik P27.3)', () => {
    // Garansi habis 60 hari lalu, diambil 10 hari lalu: rumus "30 hari setelah garansi" sudah mematikannya.
    expect(active(taken(10, { warrantyServiceUntil: ago(60) }))).toBe(true);
    expect(active(taken(31, { warrantyServiceUntil: ago(60) }))).toBe(false);
  });

  it('Dibatalkan: 30 hari sejak batal, juga bila unit dikembalikan belakangan', () => {
    const batal = (n: number, extra: Partial<Service> = {}): Service =>
      ({ ...base, status: 'batal', history: [{ status: 'batal', at: dayAt(ago(n)) }], ...extra }) as unknown as Service;
    expect(active(batal(30))).toBe(true);
    expect(active(batal(31))).toBe(false);
    expect(active(batal(40, { pickedUp: true, pickedUpAt: dayAt(ago(5)) }))).toBe(false);
  });

  it('tanggal dihitung menurut WIB, bukan UTC', () => {
    // 31 Des 2026 18.00 UTC = 1 Jan 2027 01.00 WIB: hari ke-31 sejak diambil 1 Des (WIB), tidak aktif.
    const lateUtc = new Date('2026-12-31T18:00:00.000Z');
    const s = { ...base, pickedUp: true, pickedUpAt: '2026-12-01T05:00:00.000Z' } as Service;
    expect(trackLinkActive(s, new Date('2026-12-31T05:00:00.000Z'))).toBe(true);
    expect(trackLinkActive(s, lateUtc)).toBe(false);
  });
});

describe('workshopPoint dan routeUrl (L-77, P27.2)', () => {
  const outlets = [
    { id: 'a', isPrimary: true, lat: -6.9, lng: 107.5 },
    { id: 'b', isPrimary: false, lat: -6.5, lng: 107.1 },
    { id: 'c', isPrimary: false, lat: null, lng: null },
  ];
  it('outlet tiket yang punya titik didahulukan, lalu outlet utama, lalu mana pun yang punya', () => {
    expect(workshopPoint(outlets, 'b')).toEqual({ lat: -6.5, lng: 107.1 });
    expect(workshopPoint(outlets, 'c')).toEqual({ lat: -6.9, lng: 107.5 });
    expect(workshopPoint(outlets, null)).toEqual({ lat: -6.9, lng: 107.5 });
    expect(workshopPoint([{ id: 'x', isPrimary: false, lat: 1, lng: 2 }], 'z')).toEqual({ lat: 1, lng: 2 });
    expect(workshopPoint([{ id: 'c', isPrimary: true, lat: null, lng: null }], 'c')).toBeNull();
  });

  it('titik terisi = koordinat persis; kosong = alamat; keduanya kosong = tanpa tombol', () => {
    expect(routeUrl({ lat: -6.9, lng: 107.5 }, 'Jl. X')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=-6.9,107.5',
    );
    expect(routeUrl(null, 'Jl. Ibu Ganirah No. 115, Cimahi')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Jl.%20Ibu%20Ganirah%20No.%20115%2C%20Cimahi',
    );
    expect(routeUrl(null, '   ')).toBeNull();
    // Koordinat di luar jangkauan bumi tidak dipercaya; jatuh ke alamat.
    expect(routeUrl({ lat: 999, lng: 107.5 }, 'Jl. X')).toContain('destination=Jl.%20X');
  });
});
