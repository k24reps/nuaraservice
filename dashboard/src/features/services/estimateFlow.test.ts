import { describe, expect, it } from 'vitest';
import statusModalRaw from './StatusModal.tsx?raw';
import detailRaw from './ServiceDetailPage.tsx?raw';
import formRaw from './ServiceModal.tsx?raw';
import listRaw from './ServicesPage.tsx?raw';
import notifyRaw from './NotifyModal.tsx?raw';
import handoverRaw from './HandoverModal.tsx?raw';
import topbarRaw from '../../components/layout/Topbar.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0107_estimate_approval_and_express.sql?raw';
import cancelReasonMigrationRaw from '../../../supabase/migrations/0120_service_cancel_reason.sql?raw';
import { id as idDict } from '@/i18n/id';
import { SERVICE_LIST_COLUMNS } from '@/data/types';
import { STATUS_LABELS } from '@/lib/business/services';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const statusModal = lf(statusModalRaw);
const detail = lf(detailRaw);
const form = lf(formRaw);
const list = lf(listRaw);
const notify = lf(notifyRaw);
const topbar = lf(topbarRaw);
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
  it('dari Konfirmasi biaya Pengerjaan dan Tunggu part terbuka lewat centang persetujuan; kunci tetap untuk jalur lain', () => {
    expect(statusModal).toContain('const lock = approvalOnMove(service, s) ? null : approvalBlocker(service, s);');
    expect(statusModal).toContain('aria-disabled={lock ? true : undefined}');
    expect(statusModal).toContain('lock ? toast.warning(t(lock)) : onTargetChange(s)');
  });

  it('centang "Pelanggan setuju" wajib; keputusan ditulis LEBIH DULU, baru tahap (server 0107 menolak keduanya sekaligus)', () => {
    expect(sql).toContain('Keputusan estimasi hanya bisa diubah selama tiket di Konfirmasi biaya.');
    expect(statusModal).toContain('const needsApproval = !!target && approvalOnMove(service, target);');
    expect(statusModal).toContain("if (needsApproval && !approved) return toast.warning(t('serviceStatus.approvalRequired'));");
    const decisionAt = statusModal.indexOf("estimateDecision: 'disetujui',");
    const statusAt = statusModal.indexOf("await repository.patch('services', service.id, changes);");
    expect(decisionAt).toBeGreaterThan(0);
    expect(statusAt).toBeGreaterThan(decisionAt);
    // Riwayat keputusan ikut di kedua penulisan, supaya penulisan tahap tak menimpanya.
    expect(statusModal).toContain('history: baseHistory,');
    expect(statusModal).toContain('...baseHistory,');
  });

  it('persetujuan dicatat di riwayat internal (tak tampil di halaman lacak) dengan nama dan waktu klien sebagai cadangan lokal', () => {
    expect(statusModal).toMatch(/status: 'edit' as const,[\s\S]{0,200}internal: true/);
    expect(statusModal).toContain('estimateDecidedByName: me?.name');
    expect(statusModal).toContain("note: t('estimateDecision.historyApproved'),");
  });

  it('Batal dari Konfirmasi biaya mengisi alasan "Estimasi ditolak pelanggan" yang masih bisa disunting', () => {
    expect(statusModal).toContain("if (next === 'batal' && service.status === 'konfirmasi' && !service.isExpress) {");
    expect(statusModal).toContain('setNote((v) => (v.trim() ? v : autoNote));');
    // Berganti tujuan membuang isian otomatis itu; catatan yang diketik staf tak disentuh.
    expect(statusModal).toContain("setNote((v) => (v === autoNote ? '' : v));");
  });

  it('yang tak boleh membatalkan (Teknisi) bisa mencatat ditolak saja; tahap tetap Konfirmasi biaya', () => {
    expect(statusModal).toContain(
      "service.status === 'konfirmasi' && !service.isExpress && service.estimateDecision !== 'ditolak' && !allowed.includes('batal');",
    );
    expect(statusModal).toContain("estimateDecision: 'ditolak',");
    expect(statusModal).toContain("if (!canDecideEstimate(fresh)) throw new Error(t('serviceStatus.staleTicket'));");
  });

  it('saklar servis ditunggu (Selesai + Lunas + diambil) hanya untuk tiket Express (P20.1); serah dari Lunas tetap untuk semua', () => {
    expect(statusModal).toMatch(/target === 'selesai' && !!service\.isExpress && canSetStatus\(role, 'lunas'\)/);
    expect(statusModal).toContain("(target === 'lunas' && !service.pickedUp)");
  });

  it('keputusan yang berubah di perangkat lain membuat salinan modal dianggap basi', () => {
    expect(statusModal).toContain('(fresh.estimateDecision ?? null) !== (service.estimateDecision ?? null)');
  });
});

describe('Detail tiket', () => {
  it('tombol Disetujui/Ditolak tak ada lagi di detail (L-85); keterangan keputusan tetap tampil sebagai teks', () => {
    expect(detail).not.toContain('decideEstimate');
    expect(detail).not.toContain('estimateDecision.approve');
    expect(detail).not.toContain('estimateDecision.reject\'');
    expect(detail).not.toContain('showDecide');
    expect(detail).toContain('const readout = estimateReadout(service);');
    expect(detail).toContain('data-estimate-decision={readout.tone}');
  });

  it('alasan batal tak ada di panel Penerimaan unit; di detail ia hanya di kartu riwayat tahap (dikembalikan di L-86)', () => {
    expect(detail).not.toContain('cancelReason');
    expect(detail).not.toContain('data-cancel-reason');
    expect(detail).toContain('{l.note && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{l.note}</p>}');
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
  it('penanda tindak lanjut estimasi dan badge Express ada di Daftar dan Kartu', () => {
    expect(list).toContain('const reason = followUpReason(s);');
    expect(list.match(/\{renderFollowUp\(s\)\}/g)).toHaveLength(2);
    expect(list.match(/\{s\.isExpress &&/g)).toHaveLength(2);
  });
});

describe('Tawaran WhatsApp sesudah status berubah (L-85, AFD F-05)', () => {
  it('Ubah status menawarkan template tahapnya hanya bagi yang melihat nomor pelanggan', () => {
    expect(statusModal).toMatch(
      /const offer = canSeeCustomerPhone\(role\)\s*\?\s*waOfferAfterStatus\(\{ target, isExpress: !!service\.isExpress, handedOver: express && paying \}\)\s*:\s*null;/,
    );
    expect(statusModal).toContain('if (offer) onOfferWa?.(offer);');
  });

  it('panel "Unit diserahkan" tak lagi jadi perantara: detail dan daftar langsung membuka dialog WhatsApp', () => {
    for (const src of [detail, list]) {
      expect(src).not.toContain('onHandedOver');
      expect(src).not.toContain('handover\' }');
      expect(src).toContain('waOfferAfterPickup({ nowPicked, returning');
    }
    expect(detail).toContain('onOfferWa={offerWa}');
    expect(list).toContain('onOfferWa={(template) => statusTarget && offerWa(statusTarget, template)}');
    expect(detail).not.toContain('TicketDoneModal');
    expect(statusModal).not.toContain('onHandedOver');
  });

  it('serah kurang bayar tidak membuka dialog otomatis (pesan Diambil berbunyi "lunas")', () => {
    const handover = lf(handoverRaw);
    expect(handover).not.toContain('offerWa');
    expect(handover).not.toContain('NotifyModal');
  });

  it('dialog tawaran punya tombol Lewati; tombol WhatsApp biasa membuka dialog tanpa tawaran', () => {
    expect(notify).toContain('{offer && (');
    expect(notify).toContain("{t('notify.skip')}");
    expect(detail).toContain('initialTemplate={notifyTemplate}');
    expect(detail).toContain('offer={notifyOffer}');
    expect(list).toContain('initialTemplate={notifyTemplate}');
    expect(list).toContain('offer={notifyOffer}');
  });

  it('dialog di daftar membaca baris terbaru, bukan salinan basi dari sebelum status berubah', () => {
    expect(list).toContain('service={notifyTarget ? (services.find((s) => s.id === notifyTarget.id) ?? notifyTarget) : null}');
  });
});

describe('Kamus Istilah di bilah atas (L-85)', () => {
  it('ikon bantuan di Topbar menuju /istilah untuk semua peran', () => {
    expect(topbar).toContain('<Link to="/istilah"');
    expect(topbar).toContain("aria-label={t('glossary.open')}");
    expect(topbar).toContain('<GlossaryLink />');
    // Tanpa penjaga peran: kamus terbuka untuk semua peran (tak memuat angka toko).
    const glossaryLink = topbar.slice(topbar.indexOf('function GlossaryLink'), topbar.indexOf('function AccountMenu'));
    expect(glossaryLink).not.toMatch(/canSee|isManager|role/);
  });
});

describe('Alasan batal di daftar Servis (L-86, 0120)', () => {
  const sqlCancel = lf(cancelReasonMigrationRaw);

  it('daftar cloud membaca kolom cancel_reason, bukan riwayat', () => {
    expect(SERVICE_LIST_COLUMNS.split(',')).toContain('cancel_reason');
    expect(SERVICE_LIST_COLUMNS.split(',')).not.toContain('history');
    expect(list).toContain('serviceCancelReason');
    expect(list).toContain("t('services.colCancelReason')");
    expect(idDict['services.colCancelReason']).toBe('Alasan batal');
  });

  it('server menurunkan nilainya saat pindah ke Batal; klien tak menulisnya', () => {
    expect(sqlCancel).toContain('alter table services add column if not exists cancel_reason text not null default');
    expect(sqlCancel).toContain('create trigger services_validate_cancel_reason');
    expect(sqlCancel).toContain('new.cancel_reason := service_cancel_reason(new.history);');
    expect(statusModal).not.toContain('cancelReason');
    expect(statusModal).not.toContain('cancel_reason');
  });

  it('label tahap yang diabaikan di server sama dengan STATUS_LABELS.batal di klien', () => {
    expect(sqlCancel).toContain(`in ('', '${STATUS_LABELS.batal}')`);
  });
});
