import { describe, expect, it } from 'vitest';
import entryModal from './EntryModal.tsx?raw';
import inventoryModal from '@/features/inventory/InventoryModal.tsx?raw';
import receiveModal from '@/features/suppliers/ReceiveModal.tsx?raw';
import detailPage from '@/features/services/ServiceDetailPage.tsx?raw';
import payrollData from '@/data/payroll.ts?raw';
import financeData from '@/data/financeEntry.ts?raw';
import partsData from '@/data/serviceParts.ts?raw';
import migration from '../../../supabase/migrations/0117_wallet_covers_and_stock_messages.sql?raw';
import { id } from '@/i18n/id';

/** L-81 (P18.25, P18.26, P18.30): uang keluar ditolak bila melebihi saldo; stok kurang menyebut sisa; garansi habis. */
describe('Uang keluar melebihi saldo ditolak di layar (L-81)', () => {
  it('pengeluaran: ditolak di bawah kolom nominal, tanpa "Simpan sekali lagi"', () => {
    expect(entryModal).toContain('walletShortError(target, need)');
    expect(entryModal).toContain("fail('amount', short)");
    expect(entryModal).not.toContain('overAck');
    expect(id).not.toHaveProperty(['finance.overdrawWarn']);
  });

  it('mengubah pengeluaran di akun yang sama menghitung selisih', () => {
    expect(entryModal).toContain('editing && editing.walletId === walletId ? editing.amount : 0');
  });

  it('barang masuk, PO, gaji, beli dadakan, dan ubah modal lewat penjaga yang sama', () => {
    expect(inventoryModal).toContain('assertWalletCovers(walletPick, added * unit)');
    expect(receiveModal).toContain('assertWalletCovers(payWalletId, amount)');
    expect(payrollData).toContain('assertWalletCovers(a.walletId, netPay(a.gross, a.deduction))');
    expect(financeData).toContain("if (a.kind === 'expense') await assertWalletCovers(a.walletId, a.amount)");
    expect(partsData).toContain('assertWalletCovers(input.walletId, input.amount)');
    expect(detailPage).toContain('assertWalletCovers(modalWalletId, amount - ((line.walletId ?? null) === modalWalletId ? oldAmount : 0))');
  });
});

describe('Pesan stok kurang menyebut sisa (L-81)', () => {
  it('teks layar: "tinggal n"', () => {
    expect(id['partPicker.stockLimit']).toBe('Stok {name} tinggal {n}.');
    expect(id['pos.stockLimit']).toBe('Stok "{name}" tinggal {n}.');
    expect(partsData).toContain('tinggal ${item.stock}, diminta ${-delta}');
  });
});

describe('Garansi habis menggantikan tombol Klaim Garansi (L-81)', () => {
  it('teks "Garansi <jenis> berakhir <tanggal>." di bilah aksi, hanya untuk tiket Lunas tanpa klaim berjalan', () => {
    expect(id['serviceDetail.warrantyEnded']).toBe('Garansi {kind} berakhir {date}.');
    expect(id['serviceDetail.warrantyKindService']).toBe('jasa');
    expect(id['serviceDetail.warrantyKindParts']).toBe('sparepart');
    expect(detailPage).toContain("service.status === 'lunas' && !service.warrantyClaimOf");
    expect(detailPage).toContain('warrantyExpiry(service, localDateStr())');
    expect(detailPage).toContain("key: 'claim-expired'");
    expect(detailPage).toContain('role="note"');
  });
});

describe('Migrasi 0117', () => {
  it('penjaga saldo dipasang di tujuh jalur uang keluar (sembilan fungsi ditulis ulang) dan terkunci bagi klien', () => {
    expect(migration).toContain('revoke all on function assert_wallet_covers(uuid, uuid, numeric) from public, anon, authenticated;');
    expect(migration.match(/perform assert_wallet_covers\(/g)).toHaveLength(7);
    expect(migration).toContain("raise exception 'Saldo % tidak cukup (tersisa %)', v_name, fm_rp(v_balance);");
    expect(migration).toContain("raise exception 'Stok % tinggal %, diminta %', v_name, v_stock, -v_item.delta;");
    expect(migration).toContain("raise exception 'Stok % tinggal %, perubahan % membuatnya negatif'");
    expect(migration).toContain('for update;');
  });
});
