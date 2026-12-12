import { describe, expect, it } from 'vitest';
import modalRaw from './ServiceModal.tsx?raw';
import chipsRaw from './IntakeChips.tsx?raw';
import detailRaw from './ServiceDetailPage.tsx?raw';
import settingsRaw from '../settings/OperationsSettings.tsx?raw';
import migrationRaw from '../../../supabase/migrations/0122_service_brand_damage_types.sql?raw';
import { SERVICE_LIST_COLUMNS } from '@/data/types';
import { id as idDict } from '@/i18n/id';
import { en as enDict } from '@/i18n/en';

// Checkout Windows (core.autocrlf) memberi CRLF pada ?raw.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const modal = lf(modalRaw);
const chips = lf(chipsRaw);
const detail = lf(detailRaw);
const settings = lf(settingsRaw);
const sql = lf(migrationRaw);

/**
 * Merek dan jenis kerusakan saat unit diterima (PRD F-01.13, L-99). Aturan murninya diuji di
 * deviceBrand.test.ts, draf di intakeDraft.test.ts, migrasi di scripts/simulasi/uji-0122.sql;
 * di sini yang dikunci: teks sesuai AFD dan sambungan di formulir.
 */
describe('teks sesuai AFD (F-01, F-16)', () => {
  it('label, galat, dan petunjuk form', () => {
    expect(idDict['serviceForm.brand']).toBe('Merek');
    expect(idDict['serviceForm.device']).toBe('Model');
    expect(idDict['serviceForm.brandRequired']).toBe('Merek wajib diisi untuk jenis perangkat ini');
    expect(idDict['serviceForm.deviceRequired']).toBe('Model wajib diisi');
    expect(idDict['serviceForm.damageTypes']).toBe('Jenis kerusakan');
    expect(idDict['serviceForm.damageTypesHint']).toBe('Boleh pilih lebih dari satu');
    expect(idDict['serviceForm.brandPh']).toBe('Contoh: Samsung');
    expect(idDict['serviceForm.devicePh']).toBe('Contoh: Galaxy A52');
  });

  it('kartu Pengaturan dan baris detail tiket', () => {
    expect(idDict['settingsPage.merekWajib']).toBe('Merek Wajib');
    expect(idDict['settingsPage.pMerekWajib']).toBe('Jenis perangkat yang mewajibkan merek saat tiket baru dibuat.');
    expect(idDict['serviceDetail.brand']).toBe('Merek');
    expect(idDict['serviceDetail.damageTypes']).toBe('Jenis kerusakan');
  });

  it('kamus Inggris punya semua kunci baru', () => {
    for (const k of [
      'serviceForm.brand',
      'serviceForm.brandPh',
      'serviceForm.brandSuggest',
      'serviceForm.brandRequired',
      'serviceForm.damageTypes',
      'serviceForm.damageTypesHint',
      'serviceDetail.brand',
      'serviceDetail.damageTypes',
      'settingsPage.merekWajib',
      'settingsPage.pMerekWajib',
      'settingsPage.gagalMenyimpanMerekWajib',
    ] as const) {
      expect(enDict[k as keyof typeof enDict], k).toBeTruthy();
    }
  });

  it('pilihan cepat keluhan lama sudah digantikan jenis kerusakan (tak ada kunci mati)', () => {
    expect(idDict).not.toHaveProperty('serviceForm.complaintQuick');
    expect(enDict).not.toHaveProperty('serviceForm.complaintQuick');
  });
});

describe('cermin klien dan server (0122)', () => {
  it('kolom ada di daftar kolom tiket dan di migrasi', () => {
    const cols = SERVICE_LIST_COLUMNS.split(',');
    expect(cols).toContain('brand');
    expect(cols).toContain('damage_types');
    expect(sql).toContain('add column if not exists brand text not null default');
    expect(sql).toContain("add column if not exists damage_types jsonb not null default '[]'");
  });

  it('batas di server sama dengan batas di klien', () => {
    expect(sql).toContain('char_length(brand) <= 60');
    expect(sql).toContain('jsonb_array_length(damage_types) <= 12');
  });

  it('cadangan lama tanpa kunci baru tetap bisa dipulihkan (pemicu mengisi nilai awal sebelum not null)', () => {
    expect(sql).toContain('before insert on services');
    expect(sql).toContain("new.brand := coalesce(new.brand, '')");
    expect(sql).toContain("new.damage_types := coalesce(new.damage_types, '[]'::jsonb)");
  });
});

describe('formulir tiket', () => {
  it('tulisan perangkat tersimpan gabungan; merek dan jenis kerusakan juga di kolom sendiri', () => {
    expect(modal).toContain('const savedDevice = composeDevice(savedBrand, device);');
    expect(modal).toContain('const savedBrand = canonicalBrand(brand, known);');
    // Tiket baru dan ubah tiket sama-sama menulis ketiganya; tak ada lagi device: device.trim().
    expect(modal.match(/device: savedDevice,\n\s+brand: savedBrand,\n\s+damageTypes: savedDamageTypes,/g)).toHaveLength(2);
    expect(modal).not.toContain('device: device.trim()');
  });

  it('label Merek sama di semua jenis, tanpa keterangan opsional (P46.7)', () => {
    expect(modal).toContain("label={t('serviceForm.brand')}");
    expect(modal).not.toContain('brandOptional');
    expect(idDict).not.toHaveProperty('serviceForm.brandOptional');
    expect(enDict).not.toHaveProperty('serviceForm.brandOptional');
  });

  it('merek wajib hanya untuk tiket baru dan jenis yang disaklar; Model selalu wajib', () => {
    expect(modal).toContain("if (!editing && brandRequired && !brand.trim()) return fail('brand', t('serviceForm.brandRequired'));");
    expect(modal).toContain("if (!device.trim()) return fail('device', t('serviceForm.deviceRequired'));");
    expect(modal).toContain('const brandRequired = isBrandRequiredFor(category);');
  });

  it('jenis kerusakan menggantikan chip keluhan cepat dan memakai daftar jenis perangkat', () => {
    expect(modal).toContain('<ToggleChips');
    expect(modal).toContain('items={damageChoices(complaintTemplates, damageTypes)}');
    expect(modal).not.toContain("t('serviceForm.complaintQuick')");
    expect(modal).toContain('toggleDamageType(damageTypes, complaint, type)');
  });

  it('tiket lama dibuka dengan Model = tulisan lama bila merek kosong', () => {
    expect(modal).toContain('device: modelOf(editing.device, editing.brand ?? \'\'),');
  });

  it('saran merek memakai tiket yang sudah dimuat, tanpa pengambilan baru', () => {
    expect(modal).toContain('brandSuggestions(services, category, brand)');
    expect(modal).toContain('<SuggestChips');
  });
});

describe('chip pilihan', () => {
  it('jenis kerusakan menyatakan terpilih lewat aria-pressed dan bisa dioperasikan keyboard (tombol asli)', () => {
    expect(chips).toContain('aria-pressed={on}');
    expect(chips).toContain('<button');
    expect(chips).toContain('role="group"');
    // Target sentuh 44px seperti chip lain di form.
    expect(chips).toContain('pointer-coarse:min-h-11');
  });
});

describe('Pengaturan dan detail tiket', () => {
  it('kartu Merek Wajib memakai saklar per jenis dan menyimpan daftar utuh', () => {
    expect(settings).toContain('function BrandRequiredCard()');
    expect(settings).toContain('<BrandRequiredCard />');
    expect(settings).toContain('<Switch');
    expect(settings).toContain('categories.filter((c) => (c === category ? checked : isBrandRequired(c, saved)))');
  });

  it('detail tiket menampilkan merek dan jenis kerusakan hanya bila ada', () => {
    expect(detail).toContain("service.brand ? [[t('serviceDetail.brand')");
    expect(detail).toContain("service.damageTypes?.length ? [[t('serviceDetail.damageTypes')");
  });
});
