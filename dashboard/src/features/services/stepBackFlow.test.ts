import { describe, expect, it } from 'vitest';
import detailRaw from './ServiceDetailPage.tsx?raw';
import modalRaw from './StepBackModal.tsx?raw';
import statusModalRaw from './StatusModal.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0108_step_back_stage.sql?raw';
import { STAGE_ORDER } from '@/lib/business/services';
import { id as idDict } from '@/i18n/id';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const detail = lf(detailRaw);
const modal = lf(modalRaw);
const statusModal = lf(statusModalRaw);
const sql = lf(migrationRaw);

/**
 * Mundur tahap (L-72b, F-02.4, P21). Logika murninya diuji di services.test.ts dan
 * penegakan di database di scripts/simulasi/uji-0108.sql; di sini yang dikunci:
 * cermin klien-server (urutan dan nama tahap, pesan) dan syarat di layar.
 */
describe('cermin klien dan server (0108)', () => {
  it('urutan tahap di SQL = STAGE_ORDER', () => {
    STAGE_ORDER.forEach((stage, i) => {
      expect(sql, stage).toContain(`when '${stage}' then ${i + 1}`);
    });
  });

  it('nama tahap di SQL = kamus (pesan "Mundur hanya satu langkah, ke <tahap>")', () => {
    for (const stage of STAGE_ORDER) {
      const label = idDict[`statusLabel.${stage}` as keyof typeof idDict];
      expect(sql, stage).toContain(`when '${stage}' then '${label}'`);
    }
  });

  it('pesan penolakan di SQL = pesan di AFD dan kamus', () => {
    expect(sql).toContain(idDict['stepBack.reasonRequired']);
    expect(sql).toContain('Hanya Admin atau Pemilik yang bisa memundurkan tahap.');
    expect(sql).toContain('Tiket yang sudah diambil tidak bisa dimundurkan.');
    expect(sql).toContain('Mundur hanya satu langkah, ke %.');
  });

  it('Pengerjaan -> Tunggu part tetap langkah kerja biasa, bukan mundur', () => {
    expect(sql).toContain("not (p_from = 'pengerjaan' and p_to = 'tunggu')");
    expect(sql).toContain("('pengerjaan', 'tunggu'), ('pengerjaan', 'selesai')");
    // Daftar langkah maju tidak memuat Selesai -> Pengerjaan (itu mundur, P21.3).
    const forward = sql.slice(sql.indexOf('v_forward :='), sql.indexOf('if v_forward then'));
    expect(forward).not.toContain("('selesai', 'pengerjaan')");
  });
});

describe('Layar', () => {
  it('tombol "Mundurkan tahap" hanya bila riwayat sudah termuat dan peran boleh', () => {
    expect(detail).toContain('history.length > 0 && stepBackTarget(service, role, history)');
    expect(detail).toContain("t('stepBack.action')");
    expect(modal).toContain('history.length > 0 ? stepBackTarget(service, me?.role, history) : null');
  });

  it('alasan wajib: kosong ditolak sebelum menulis; tujuan dihitung ulang dari riwayat terbaru', () => {
    expect(modal).toContain("if (!why) return setError(t('stepBack.reasonRequired'));");
    expect(modal).toContain('stepBackTarget(fresh, me?.role, fresh.history ?? []) !== target');
  });

  it('entri riwayat internal berisi alasan; keputusan dihapus hanya bila aturannya berlaku; garansi dihapus dari Selesai', () => {
    expect(modal).toMatch(/internal: true,\s*reason: why,/);
    expect(modal).toContain('stepBackClearsDecision(service, target)');
    // Garansi dan diskon (L-74) sama-sama ditetapkan saat Selesai, jadi sama-sama dihapus saat mundur dari sana.
    const fromSelesaiPatch = modal.slice(modal.indexOf('...(fromSelesai'), modal.indexOf('// Server menghapusnya juga'));
    expect(fromSelesaiPatch).toContain('warrantyServiceUntil: null');
    expect(fromSelesaiPatch).toContain('warrantyPartsUntil: null');
    expect(fromSelesaiPatch).toContain('spareparts: parts');
    expect(fromSelesaiPatch).toContain('discount: 0');
    expect(fromSelesaiPatch).toContain("discountByName: ''");
  });

  it('"buka lagi" di Ubah Status sudah hilang: Selesai -> Pengerjaan hanya lewat mundur', () => {
    expect(statusModal).not.toContain('const reopening');
    expect(statusModal).not.toContain('serviceStatus.reopenNote');
  });
});
