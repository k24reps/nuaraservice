import { describe, expect, it } from 'vitest';
import {
  isLinkUnsent,
  linkUnsentCount,
  visibleWaTemplateKeys,
  waOfferAfterPickup,
  waOfferAfterStatus,
  waSentEntry,
} from './waLog';
import { DEFAULT_WA_TEMPLATES, WA_TEMPLATE_LABELS, WA_TEMPLATE_VARS, resolveWaTemplates, serviceVars } from './notify';
import type { Organization, Service } from '@/data/types';

const NOW = '2026-12-01T10:00:00.000Z';
const sari = { id: 'm-sari', name: 'Admin Sari' };

describe('catatan pengiriman WhatsApp (F-05.4, L-76)', () => {
  it('"Pesan Selesai dikirim" oleh Admin Sari, waktu, internal', () => {
    expect(waSentEntry({ kind: 'selesai', me: sari, now: NOW })).toEqual({
      at: NOW,
      status: 'edit',
      by: 'm-sari',
      byName: 'Admin Sari',
      note: 'Pesan Selesai dikirim',
      internal: true,
      waKind: 'selesai',
    });
  });

  it('jenis pesan mengikuti label template; entri selalu internal (tak tampil di halaman lacak)', () => {
    for (const kind of Object.keys(DEFAULT_WA_TEMPLATES) as (keyof typeof DEFAULT_WA_TEMPLATES)[]) {
      const e = waSentEntry({ kind, me: sari, now: NOW });
      expect(e.note).toBe(`Pesan ${WA_TEMPLATE_LABELS[kind]} dikirim`);
      expect(e.internal).toBe(true);
      expect(e.waKind).toBe(kind);
    }
    expect(waSentEntry({ kind: 'ulasan', me: sari, now: NOW }).note).toBe('Pesan Minta ulasan dikirim');
  });

  it('tanpa pengguna aktif: nama dan id kosong, bukan galat', () => {
    expect(waSentEntry({ kind: 'diterima', me: null, now: NOW })).toMatchObject({ by: '', byName: '' });
  });
});

describe('isLinkUnsent: penanda "Link belum dikirim"', () => {
  const t = (over: Partial<Pick<Service, 'linkSentAt' | 'status' | 'pickedUp'>> = {}) => ({
    linkSentAt: null,
    status: 'diterima' as const,
    pickedUp: false,
    ...over,
  });

  it('tiket berjalan tanpa catatan pesan Diterima ditandai', () => {
    expect(isLinkUnsent(t())).toBe(true);
    expect(isLinkUnsent({ status: 'pengerjaan', pickedUp: false })).toBe(true); // kolom belum ada di baris
    expect(isLinkUnsent(t({ status: 'selesai' }))).toBe(true);
  });

  it('hilang begitu pesan Diterima tercatat', () => {
    expect(isLinkUnsent(t({ linkSentAt: '2026-12-01T09:00:00.000Z' }))).toBe(false);
  });

  it('tiket yang sudah diambil atau dibatalkan tak lagi ditandai', () => {
    expect(isLinkUnsent(t({ pickedUp: true }))).toBe(false);
    expect(isLinkUnsent(t({ status: 'batal' }))).toBe(false);
  });

  it('hitungan', () => {
    expect(linkUnsentCount([t(), t(), t({ linkSentAt: NOW }), t({ status: 'batal' })])).toBe(2);
    expect(linkUnsentCount([])).toBe(0);
  });
});

describe('pesan minta ulasan Google (F-05.3, L-76, P26.2)', () => {
  const keys = Object.keys(DEFAULT_WA_TEMPLATES);

  it('tab "Minta ulasan" hanya bila link ulasan diisi', () => {
    expect(visibleWaTemplateKeys(keys, true)).toContain('ulasan');
    expect(visibleWaTemplateKeys(keys, false)).not.toContain('ulasan');
    // Yang lain tetap utuh: tujuh template lama.
    expect(visibleWaTemplateKeys(keys, false)).toEqual(keys.filter((k) => k !== 'ulasan'));
    expect(visibleWaTemplateKeys(keys, false)).toHaveLength(7);
  });

  it('pesan "Diambil" tetap ucapan terima kasih dan garansi, tanpa ajakan ulasan', () => {
    expect(DEFAULT_WA_TEMPLATES.diambil).toContain('sudah diambil dan lunas');
    expect(DEFAULT_WA_TEMPLATES.diambil).not.toContain('{link_ulasan}');
    expect(DEFAULT_WA_TEMPLATES.ulasan).toContain('{link_ulasan}');
  });

  it('ulasan ada di urutan tab setelah Diambil dan di daftar variabel', () => {
    expect(keys.indexOf('ulasan')).toBe(keys.indexOf('diambil') + 1);
    expect(WA_TEMPLATE_VARS).toContain('link_ulasan');
    expect(WA_TEMPLATE_LABELS.ulasan).toBe('Minta ulasan');
  });

  it('{link_ulasan} terisi dari Pengaturan; link tak sah atau kosong menjadi kosong', () => {
    const svc = { customerName: 'Pak Budi', serviceNo: 'NS-0012', device: 'Samsung A54', status: 'selesai', finalCost: 450000, downPayment: 0, estimateCost: 0 } as Service;
    const org = (reviewUrl?: string) => ({ name: 'Nuara Service', settings: { reviewUrl } }) as unknown as Organization;
    expect(serviceVars(svc, org('https://g.page/r/nuara/review')).link_ulasan).toBe('https://g.page/r/nuara/review');
    expect(serviceVars(svc, org('  https://g.page/r/nuara/review  ')).link_ulasan).toBe('https://g.page/r/nuara/review');
    expect(serviceVars(svc, org('http://g.page/r/nuara')).link_ulasan).toBe('');
    expect(serviceVars(svc, org('javascript:alert(1)')).link_ulasan).toBe('');
    expect(serviceVars(svc, org(undefined)).link_ulasan).toBe('');
  });

  it('pengaturan Pemilik atas template tetap berlaku, termasuk template baru', () => {
    const t = resolveWaTemplates({ ulasan: 'Ulas kami: {link_ulasan}', diambil: '' });
    expect(t.ulasan).toBe('Ulas kami: {link_ulasan}');
    expect(t.diambil).toBe(DEFAULT_WA_TEMPLATES.diambil);
  });
});

describe('tawaran WhatsApp sesudah status berubah (L-85, P32)', () => {
  const offer = (target: Parameters<typeof waOfferAfterStatus>[0]['target'], over: { isExpress?: boolean; handedOver?: boolean } = {}) =>
    waOfferAfterStatus({ target, isExpress: false, handedOver: false, ...over });

  it('lima tahap yang punya template ditawari, dengan template yang sama dengan nama tahapnya', () => {
    expect(offer('konfirmasi')).toBe('konfirmasi');
    expect(offer('tunggu')).toBe('tunggu');
    expect(offer('selesai')).toBe('selesai');
    expect(offer('batal')).toBe('batal');
  });

  it('Diagnosa, Pengerjaan, Lunas tanpa serah, dan Diterima tidak ditawari', () => {
    for (const s of ['diterima', 'diagnosa', 'pengerjaan', 'lunas'] as const) expect(offer(s)).toBeNull();
  });

  it('tiket Express melompati Konfirmasi biaya, jadi pesan konfirmasi tak ditawari', () => {
    expect(offer('konfirmasi', { isExpress: true })).toBeNull();
    expect(offer('selesai', { isExpress: true })).toBe('selesai');
  });

  it('lunas sekaligus diserahkan (Express, Serahkan unit) mengabarkan serahnya, bukan tahapnya', () => {
    expect(offer('selesai', { isExpress: true, handedOver: true })).toBe('diambil');
    expect(offer('lunas', { handedOver: true })).toBe('diambil');
  });

  it('setiap kunci yang ditawarkan adalah template yang ada', () => {
    for (const s of ['konfirmasi', 'tunggu', 'selesai', 'batal'] as const) expect(offer(s)! in DEFAULT_WA_TEMPLATES).toBe(true);
    expect('diambil' in DEFAULT_WA_TEMPLATES).toBe(true);
  });
});

describe('tawaran WhatsApp sesudah Tandai diambil (L-85)', () => {
  it('unit yang diserahkan ditawari pesan Diambil', () => {
    expect(waOfferAfterPickup({ nowPicked: true, returning: false })).toBe('diambil');
  });

  it('membatalkan tanda ambil dan tiket Dibatalkan yang dikembalikan tidak ditawari', () => {
    expect(waOfferAfterPickup({ nowPicked: false, returning: false })).toBeNull();
    expect(waOfferAfterPickup({ nowPicked: true, returning: true })).toBeNull();
    expect(waOfferAfterPickup({ nowPicked: false, returning: true })).toBeNull();
  });
});
