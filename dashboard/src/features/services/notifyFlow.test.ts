import { describe, expect, it } from 'vitest';
import modalRaw from './NotifyModal.tsx?raw';
import detailRaw from './ServiceDetailPage.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import dashboardRaw from '../dashboard/DashboardPage.tsx?raw';
import seedRaw from '../../dev/seed.ts?raw';
import migrationRaw from '../../../supabase/migrations/0113_service_link_sent.sql?raw';
import { SERVICE_LIST_COLUMNS } from '@/data/types';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const modal = lf(modalRaw);
const detail = lf(detailRaw);
const list = lf(listRaw);
const dashboardPage = lf(dashboardRaw);
const seed = lf(seedRaw);
const sql = lf(migrationRaw);

/**
 * Kabar WA (F-05, L-76). Aturan murninya diuji di waLog.test.ts, waSend.test.ts, dan notify tests;
 * penanda di database di scripts/simulasi/uji-0113.sql; di sini yang dikunci: teks sesuai AFD,
 * urutan catat-lalu-buka, dan syarat di layar.
 */
describe('teks sesuai AFD (F-05)', () => {
  it('pencatatan gagal, Salin pesan, petunjuk ulasan, kartu, dan penanda', () => {
    expect(idDict['notify.notRecorded']).toBe('Belum tercatat. Cek koneksi, lalu tekan lagi.');
    expect(idDict['notify.copyMessage']).toBe('Salin pesan');
    expect(idDict['notify.messageCopied']).toBe('Pesan disalin');
    expect(idDict['notify.messageCopyFailed']).toBe('Gagal menyalin pesan');
    expect(idDict['notify.reviewMissing']).toBe('Isi link ulasan Google di Pengaturan.');
    expect(idDict['dashboard.alert.linkUnsent']).toBe('tiket, link tracking belum dikirim');
    expect(idDict['serviceDetail.linkUnsent']).toBe('Link belum dikirim');
    expect(idDict['services.awaitingLink']).toBe('Link belum dikirim');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const k of [
      'notify.notRecorded',
      'notify.copyMessage',
      'notify.messageCopied',
      'notify.messageCopyFailed',
      'notify.reviewMissing',
      'dashboard.alert.linkUnsent',
      'serviceDetail.linkUnsent',
      'services.awaitingLink',
      'services.awaitingLinkOffAria',
    ] as const) {
      expect(enDict[k], k).toBeTruthy();
    }
  });
});

describe('dialog WhatsApp', () => {
  it('mencatat SEBELUM membuka WhatsApp; gagal mencatat = tidak dibuka dan staf diberi tahu', () => {
    const send = modal.slice(modal.indexOf('const sendWa = async'), modal.indexOf('const copyMessage'));
    const record = send.indexOf('await recordWaSend(repository, service, templateKey, me)');
    const open = send.indexOf("window.open(waLink(service.customerPhone, message), '_blank')");
    expect(record).toBeGreaterThan(-1);
    expect(open).toBeGreaterThan(record);
    expect(send).toContain("setError(t('notify.notRecorded'))");
    // Pada galat, fungsi berhenti (return) sebelum window.open.
    expect(send.slice(record, open)).toContain('return;');
  });

  it('Salin pesan menyalin teks lengkap dan tidak mencatat pengiriman', () => {
    const copy = modal.slice(modal.indexOf('const copyMessage'), modal.indexOf('const copyTracking'));
    expect(copy).toContain('navigator.clipboard.writeText(message)');
    expect(copy).not.toContain('recordWaSend');
  });

  it('tab "Minta ulasan" hanya bila link ulasan diisi; petunjuk hanya untuk Pemilik', () => {
    expect(modal).toContain('visibleWaTemplateKeys(Object.keys(templates) as TemplateKey[], hasReviewLink, handedUnpaid)');
    expect(modal).toContain("const hasReviewLink = getReviewUrl() !== '';");
    expect(modal).toContain("me?.role === 'owner' && !hasReviewLink");
    expect(modal).toContain("{templateKeys.map((k) => (");
  });
});

describe('dialog untuk tiket yang diserahkan kurang bayar (L-93)', () => {
  it('mulai di pesan kurang bayar; pilihan yang tak lagi ditawarkan jatuh ke bawaan tiket', () => {
    expect(modal).toContain('const handedUnpaid = !!service && isHandedUnpaid(service);');
    expect(modal).toContain('else if (open && service && isHandedUnpaid(service)) setPickedKey(defaultWaTemplate(service));');
    expect(modal).toContain('templateKeys.includes(pickedKey)');
    expect(modal).toContain('onClick={() => setPickedKey(k)}');
  });
});

describe('penanda dan kartu "Link belum dikirim"', () => {
  it('detail: hanya Admin dan Pemilik yang melihat penanda', () => {
    expect(detail).toContain('{isManager && isLinkUnsent(service) && (');
    expect(detail).toContain("t('serviceDetail.linkUnsent')");
  });

  it('kartu Beranda untuk Admin dan Pemilik, menaut ke saringan link di daftar', () => {
    expect(dashboardPage).toContain("'link-unsent': {");
    expect(dashboardPage).toContain('isMgr ? linkUnsentCount(open) : 0');
    expect(list).toContain(': isLinkUnsent(s)');
    expect(list).toContain("link: { label: 'services.awaitingLink', aria: 'services.awaitingLinkOffAria' }");
  });

  it('tiket demo dianggap sudah dikabari, seperti data lama saat migrasi', () => {
    expect(seed).toContain('linkSentAt: createdAt,');
  });
});

describe('server (0113)', () => {
  it('kolom ada di daftar kolom tiket dan di migrasi', () => {
    expect(SERVICE_LIST_COLUMNS.split(',')).toContain('link_sent_at');
    expect(sql).toContain('add column link_sent_at timestamptz');
  });

  it('data lama diisi hanya saat kolom dibuat, supaya migrasi ulang tak menghapus penanda tiket baru', () => {
    const doBlock = sql.slice(sql.indexOf('do $$'), sql.indexOf('create or replace function services_validate_link_sent'));
    expect(doBlock).toContain('if not exists (');
    expect(doBlock).toContain("column_name = 'link_sent_at'");
    expect(doBlock).toContain('update services set link_sent_at = created_at;');
    // Tak ada update tak bersyarat di luar blok itu.
    expect(sql.replace(doBlock, '')).not.toMatch(/update services set link_sent_at/);
  });

  it('hanya Admin atau Pemilik, sekali, waktu dari server; tiket baru mulai kosong', () => {
    expect(sql).toContain("raise exception 'Hanya Admin atau Pemilik yang bisa mencatat pengiriman link.'");
    expect(sql).toContain('new.link_sent_at := now();');
    expect(sql).toContain('new.link_sent_at := old.link_sent_at;');
    expect(sql).toContain("if tg_op = 'INSERT' then");
    expect(sql).toContain('if auth.uid() is null then');
  });
});
