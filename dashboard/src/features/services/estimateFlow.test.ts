import { describe, expect, it } from 'vitest';
import statusModalRaw from './StatusModal.tsx?raw';
import detailRaw from './ServiceDetailPage.tsx?raw';
import formRaw from './ServiceModal.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0107_estimate_approval_and_express.sql?raw';
import { id as idDict } from '@/i18n/id';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const statusModal = lf(statusModalRaw);
const detail = lf(detailRaw);
const form = lf(formRaw);
const list = lf(listRaw);
const sql = lf(migrationRaw);

/**
 * Persetujuan estimasi dan Express (L-72). Komponennya terlalu berat untuk
 * dirender; yang dikunci adalah SYARAT yang membungkus tiap kontrol, dan bahwa
 * pesan di server (0107) sama persis dengan teks di AFD/kamus. Logika murninya
 * diuji di services.test.ts; penegakan di database di scripts/simulasi/uji-0107.sql.
 */
describe('pesan server = pesan layar (AFD F-02, F-03)', () => {
  it.each([
    'Estimasi belum disetujui pelanggan. Tandai persetujuan dulu.',
    'Estimasi sudah disetujui. Selisih biaya diisi di biaya final saat Selesai.',
  ])('migrasi 0107 memuat: %s', (msg) => {
    expect(sql).toContain(msg);
  });

  it('kamus dan migrasi memakai kalimat yang sama untuk kunci persetujuan dan estimasi terkunci', () => {
    expect(sql).toContain(idDict['serviceFlow.needApproval']);
    expect(sql).toContain(idDict['serviceFlow.estimateLocked']);
  });

  it('pesan urutan tahap memuat syaratnya', () => {
    expect(sql).toContain('Tiket biasa harus melewati Konfirmasi biaya dan disetujui dulu.');
    expect(sql).toContain('Selesai hanya bisa dari tahap Pengerjaan.');
    // Tabrakan dua perangkat tetap memakai pesan lama (P18.41).
    expect(sql).toContain('Status tiket sudah berubah di perangkat lain (sekarang %). Muat ulang halaman lalu coba lagi.');
  });
});

describe('Ubah Status', () => {
  it('Pengerjaan dan Tunggu part terkunci di pemilih tahap dan ketukannya menjelaskan syaratnya', () => {
    expect(statusModal).toContain('const lock = approvalBlocker(service, s);');
    expect(statusModal).toContain('aria-disabled={lock ? true : undefined}');
    expect(statusModal).toContain('lock ? toast.warning(t(lock)) : onTargetChange(s)');
  });

  it('saklar servis ditunggu (Selesai + Lunas + diambil) hanya untuk tiket Express (P20.1); serah dari Lunas tetap untuk semua', () => {
    expect(statusModal).toMatch(/target === 'selesai' && !!service\.isExpress && canSetStatus\(role, 'lunas'\)/);
    expect(statusModal).toContain("(target === 'lunas' && !service.pickedUp)");
  });

  it('Ditolak oleh Admin/Pemilik membuka tujuan Dibatalkan dengan catatan terisi', () => {
    expect(statusModal).toContain('initialTarget && allowed.includes(initialTarget)');
    expect(statusModal).toContain("setNote(initialNote ?? '')");
    expect(detail).toContain("setStatusPreset({ target: 'batal', note: t('estimateDecision.cancelNote') })");
    expect(detail).toContain("if (decision === 'ditolak' && isManager)");
  });

  it('keputusan yang berubah di perangkat lain membuat salinan modal dianggap basi', () => {
    expect(statusModal).toContain('(fresh.estimateDecision ?? null) !== (service.estimateDecision ?? null)');
  });
});

describe('Detail tiket', () => {
  it('tombol Disetujui/Ditolak hanya bagi yang boleh mengubah tiket itu, hanya di Konfirmasi biaya', () => {
    expect(detail).toContain('const showDecide = canWork && canDecideEstimate(service);');
    expect(detail).toContain("if (!canDecideEstimate(fresh)) throw new Error(t('serviceStatus.staleTicket'));");
  });

  it('keputusan dicatat di riwayat internal (tak tampil di halaman lacak) dengan nama dan waktu klien sebagai cadangan lokal', () => {
    expect(detail).toMatch(/status: 'edit' as const,[\s\S]{0,200}internal: true/);
    expect(detail).toContain('estimateDecidedByName: me?.name');
  });

  it('badge Express di samping nomor tiket', () => {
    expect(detail).toContain("{service.isExpress && <Badge variant=\"highlight\">{t('serviceFlow.express')}</Badge>}");
  });
});

describe('Form tiket', () => {
  it('jenis tiket = pemilih (bukan kotak centang), terkunci saat mengubah tiket', () => {
    expect(form).toContain("label={t('serviceForm.kind')}");
    expect(form).toContain("value={express ? 'express' : 'biasa'}");
    expect(form).toContain('disabled={!!editing}');
    expect(form).not.toMatch(/Checkbox[^\n]*express/i);
  });

  it('Express: estimasi wajib, langsung Pengerjaan, Disetujui atas nama pencatat, jejak internal', () => {
    expect(form).toContain("if (!editing && express && !parseRpInput(estimateCost)) return fail('estimate', t('serviceForm.expressNeedsEstimate'));");
    expect(form).toContain("status: express ? 'pengerjaan' : 'diterima',");
    expect(form).toContain("estimateDecision: express ? 'disetujui' : null,");
    expect(form).toContain("note: t('estimateDecision.expressHistory'),");
  });

  it('estimasi yang sudah Disetujui terkunci di form dan tak ikut dikirim', () => {
    expect(form).toContain('const estimateLocked = !!editing && isEstimateLocked(editing);');
    expect(form).toContain('disabled={estimateLocked}');
    expect(form).toContain('...(estimateLocked ? {} : { estimateCost: parseRpInput(estimateCost) }),');
  });
});

describe('Daftar Servis', () => {
  it('label "Perlu ditindaklanjuti" dan badge Express ada di Daftar dan Kartu', () => {
    expect(list).toContain('const reason = followUpReason(s);');
    expect(list.match(/\{renderFollowUp\(s\)\}/g)).toHaveLength(2);
    expect(list.match(/\{s\.isExpress &&/g)).toHaveLength(2);
  });
});
