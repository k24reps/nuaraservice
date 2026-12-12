import { describe, expect, it } from 'vitest';
import modalRaw from './ServiceModal.tsx?raw';
import draftRaw from './intakeDraft.ts?raw';
import migrationRaw from '../../../supabase/migrations/0112_service_client_key.sql?raw';
import { SERVICE_LIST_COLUMNS } from '@/data/types';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const modal = lf(modalRaw);
const draftSrc = lf(draftRaw);
const sql = lf(migrationRaw);

/**
 * Form tiket baru (F-01.1, F-01.3, F-01.11, F-01.12, L-75). Aturan murninya diuji di phone.test.ts,
 * intakeDraft.test.ts, dan serviceCreate.test.ts, penegakan penanda di scripts/simulasi/uji-0112.sql;
 * di sini yang dikunci: teks sesuai AFD dan sambungan di formulir.
 */
describe('teks sesuai AFD (F-01)', () => {
  it('pesan di bawah kolom, Coba lagi, dan tiket yang sudah tersimpan', () => {
    expect(idDict['serviceForm.phoneInvalid']).toBe('Nomor WA harus nomor seluler Indonesia, misalnya 0812 3456 7890.');
    expect(idDict['serviceForm.complaintRequired']).toBe('Pilih minimal satu keluhan atau isi keluhan lain.');
    expect(idDict['serviceForm.retryNotSaved']).toBe('Belum tersimpan. Cek koneksi internet, lalu tekan Coba lagi.');
    expect(idDict['serviceForm.retry']).toBe('Coba lagi');
    expect(idDict['serviceForm.alreadySaved']).toBe('Tiket {no} sudah tersimpan.');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const k of ['phoneInvalid', 'complaintRequired', 'retryNotSaved', 'retry', 'alreadySaved'] as const) {
      expect(enDict[`serviceForm.${k}` as keyof typeof enDict], k).toBeTruthy();
    }
  });
});

describe('cermin klien dan server (0112)', () => {
  it('nama indeks yang dikenali klien ada di migrasi', () => {
    expect(sql).toContain('create unique index if not exists uq_services_client_key');
    expect(sql).toContain('where client_key is not null');
    expect(sql).toContain('(org_id, client_key)');
  });

  it('kolom penanda ada di daftar kolom tiket dan di migrasi', () => {
    expect(SERVICE_LIST_COLUMNS.split(',')).toContain('client_key');
    expect(sql).toContain('add column if not exists client_key text');
  });

  it('penanda hanya bisa diisi saat tiket dibuat', () => {
    expect(sql).toContain('new.client_key := old.client_key');
    expect(sql).toContain('if auth.uid() is not null then');
  });
});

describe('formulir tiket baru', () => {
  it('nomor WA divalidasi dan disimpan seragam (tiket dan pelanggan)', () => {
    expect(modal).toContain('canonicalIdPhone(customerPhone)');
    expect(modal).toContain("fail('phone', t('serviceForm.phoneInvalid'))");
    expect(modal).toContain('customerPhone: phone,');
    expect(modal).toMatch(/phone,\n\s+email: '',/);
    // Pelanggan lama bernomor 08xx ikut diseragamkan (P24).
    expect(modal).toContain('const reformatted = customer.phone !== phone;');
    // Nomor yang diketik tak pernah disimpan apa adanya: hanya bentuk seragam `phone`.
    expect(modal).not.toMatch(/customerPhone: customerPhone\.trim\(\)/);
    expect(modal).not.toMatch(/phone: customerPhone\.trim\(\)/);
  });

  it('pesan nomor WA dan keluhan di bawah kolomnya; galat lain di puncak; gulir ke kolom yang salah', () => {
    expect(modal).toContain("error={invalid('phone') ? error : undefined}");
    expect(modal).toContain("error={invalid('complaint') ? error : undefined}");
    // L-99: Merek dan Model juga menampilkan pesannya di bawah kolom sendiri.
    expect(modal).toContain("{invalid('phone') || invalid('complaint') || invalid('brand') || invalid('device') ? '' : error}");
    expect(modal).toContain('#service-intake [aria-invalid="true"]');
    expect(modal).toContain("scrollIntoView({ block: 'center' })");
  });

  it('minimal satu keluhan wajib untuk tiket baru; pilihan cepat menurut jenis perangkat', () => {
    expect(modal).toContain("if (!editing && !complaint.trim()) return fail('complaint', t('serviceForm.complaintRequired'));");
    expect(modal).toContain('getComplaintTemplatesFor(category)');
    expect(modal).not.toContain('getComplaintTemplates()');
    expect(modal).toContain("invalid={invalid('complaint')}");
  });

  it('satu penanda per form: ikut tiket, dipakai ulang, diganti hanya sesudah tersimpan atau dikosongkan', () => {
    expect(modal).toContain('const [clientKey, setClientKey] = useState(() => newId());');
    expect(modal).toContain('clientKey,\n          customerId: customer.id,');
    expect(modal).toContain('saveNewService(repository, record)');
    expect(modal).not.toContain("repository.put('services', record)");
    expect(modal).toContain('setClientKey(stored?.clientKey ?? newId());');
    // Penanda baru hanya di dua tempat: sesudah tersimpan dan sesudah Kosongkan.
    expect(modal.match(/setClientKey\(newId\(\)\)/g)).toHaveLength(2);
  });

  it('koneksi putus: isian tetap, pesan AFD, tombol berubah menjadi Coba lagi', () => {
    expect(modal).toContain('if (!editing && isConnectionError(e))');
    expect(modal).toContain("setError(t('serviceForm.retryNotSaved'))");
    expect(modal).toContain("{retry ? t('serviceForm.retry') : t('common.save')}");
  });

  it('draf: dibaca saat dibuka, ditulis selagi mengetik dan saat ditutup, dihapus sesudah tersimpan', () => {
    expect(modal).toContain('readStoredDraft(draftOwner.orgId, draftOwner.userId)');
    expect(modal).toContain('writeStoredDraft(');
    expect(modal).toContain('window.setTimeout(() => {');
    expect(modal).toContain('flushDraft();');
    expect(modal).toContain('if (draftOwner) clearStoredDraft(draftOwner.orgId, draftOwner.userId);');
    // Draf di memori modul (hilang saat dimuat ulang) sudah diganti penyimpanan browser.
    expect(modal).not.toMatch(/let intakeDraft/);
    expect(modal).not.toMatch(/intakeDraft = /);
  });

  it('draf tak pernah memuat isi kunci layar', () => {
    expect(draftSrc).not.toContain('lockSecret');
    expect(draftSrc).toContain('sengaja TIDAK ikut draf');
    const snapshot = modal.slice(modal.indexOf('const snapshot = (): IntakeDraft'), modal.indexOf('const hasContent'));
    expect(snapshot).not.toContain('lockSecret');
  });
});
