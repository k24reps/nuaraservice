import { describe, expect, it } from 'vitest';
import { id } from './id';
import { en } from './en';
import { interpolate } from '@/lib/business/notify';
import { GLOSSARY } from '@/features/glossary/terms';
import servicesRaw from '@/features/services/ServicesPage.tsx?raw';

/**
 * Bunyi hasil keputusan Pemilik di P43 (L-97): penanda baris daftar Servis dan
 * kata "beban operasional". Mengunci KEPUTUSANNYA, bukan sekadar kamus.
 */
describe('teks penanda dan istilah L-97', () => {
  it('Servis: tiket tanpa aktivitas hanya menyatakan fakta, tanpa tooltip', () => {
    expect(interpolate(id['services.stalledDays'], { n: '3' })).toBe('3 hari tanpa aktivitas');
    expect(interpolate(id['services.stalledDays'], { n: '9' })).toBe('9 hari tanpa aktivitas');
    expect('services.stallHint' in id).toBe(false);
    expect('services.stallHint' in en).toBe(false);
    const stall = servicesRaw.slice(servicesRaw.indexOf('const renderStall'), servicesRaw.indexOf('const renderFollowUp'));
    expect(stall).toContain("t('services.stalledDays')");
    expect(stall).not.toContain('title=');
    // Chip yang menyaring tiket yang sama tetap menyebut tindakannya.
    expect(id['services.stalled']).toBe('Perlu ditindak');
  });

  it('Servis: penanda estimasi menyebut alasannya, bukan satu kalimat untuk dua sebab', () => {
    expect(id['serviceFlow.followUpUndecided']).toBe('Estimasi menunggu keputusan');
    expect(id['serviceFlow.followUpRejected']).toBe('Estimasi ditolak, belum dibatalkan');
    expect('serviceFlow.followUp' in id).toBe(false);
    expect('serviceFlow.followUp' in en).toBe(false);
    expect(en['serviceFlow.followUpUndecided']).toBeTruthy();
    expect(en['serviceFlow.followUpRejected']).toBeTruthy();
    const follow = servicesRaw.slice(servicesRaw.indexOf('const renderFollowUp'), servicesRaw.indexOf('// Lencana status'));
    expect(follow).toContain("t(reason === 'rejected' ? 'serviceFlow.followUpRejected' : 'serviceFlow.followUpUndecided')");
    expect(follow).toContain('data-follow-up={reason}');
    expect(servicesRaw).not.toContain("'serviceFlow.followUp'");
    // Sama dengan dua kartu "Perlu Tindakan" di Dashboard (sebab yang sama, kata yang sama).
    expect(id['dashboard.alert.estimateUndecided']).toMatch(/^Estimasi menunggu keputusan/);
    expect(id['dashboard.alert.estimateRejected']).toMatch(/^Estimasi ditolak, tiket belum dibatalkan/);
  });

  it('Servis: kalimat estimasi boleh turun baris, penanda tanpa aktivitas tetap satu baris', () => {
    // Terukur di /demo 1366px: kolom status 176px, kalimat estimasi 180 dan 198px.
    // Dengan whitespace-nowrap ia meluap dari wadahnya.
    const stall = servicesRaw.slice(servicesRaw.indexOf('const renderStall'), servicesRaw.indexOf('const renderFollowUp'));
    const follow = servicesRaw.slice(servicesRaw.indexOf('const renderFollowUp'), servicesRaw.indexOf('// Lencana status'));
    expect(stall).toContain('whitespace-nowrap');
    expect(follow).not.toContain('whitespace-nowrap');
    expect(follow).toContain('items-start');
  });

  it('Overhead: kata "overhead" tak tersisa di nilai kamus (nama kunci dan placeholder dikecualikan)', () => {
    const tampil = (v: unknown) => String(v).replace(/\{[^}]*\}/g, '');
    expect(Object.entries(id).filter(([, v]) => /overhead/i.test(tampil(v))).map(([k]) => k)).toEqual([]);
    expect(Object.entries(en).filter(([, v]) => /overhead/i.test(tampil(v))).map(([k]) => k)).toEqual([]);
  });

  it('Overhead: bunyi di Dashboard, Keuangan, Laporan, dan Kalkulator', () => {
    expect(id['dashboard.verdictThin']).toBe('Kas naik, laba kotor belum menutup beban operasional');
    expect(id['finance.groupOverhead']).toBe('Beban Operasional');
    expect(id['reports.plOverhead']).toBe('Beban operasional');
    expect(id['reports.beBreakdown']).toBe('Rincian beban operasional');
    expect(id['reports.beGrossVsOverhead']).toBe('Laba kotor vs beban operasional periode ini');
    expect(id['quote.ownerNote']).toContain('Belum dikurangi beban operasional seperti gaji, sewa, dan listrik.');
    expect(en['finance.groupOverhead']).toBe('Operating Expenses');
  });

  it('Kamus Istilah: judul "Beban Operasional", kata lama hanya disebut sekali sebagai sinonim', () => {
    const entry = GLOSSARY.find((g) => g.id === 'overhead');
    expect(entry?.term).toBe('Beban Operasional');
    expect(entry?.body).toMatch(/^Juga disebut overhead\./);
    const semua = GLOSSARY.flatMap((g) => [g.term, g.short, g.body, g.formula ?? '', g.example ?? '']);
    expect(semua.filter((t) => /overhead/i.test(t))).toHaveLength(1);
  });
});
