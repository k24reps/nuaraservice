/**
 * Pure business logic for the service ticket lifecycle.
 * No DOM/repository dependencies → fully unit-testable. The UI layer
 * calls these to compute next states, then persists via the repository.
 */
import type { ServiceHistoryEntry,
  ClaimItem,
  Service,
  ServiceStatus,
  ServiceSparepart,
  Role,
} from '@/data/types';
import { addDays } from '@/lib/time';
import type { TranslationKey } from '@/i18n';

/**
 * Allowed status transitions (state machine). Cermin trigger
 * services_guard_integrity (0107, AFD F-02):
 *   Diterima -> Diagnosa (boleh dilewati) -> Konfirmasi biaya (wajib untuk
 *   tiket Biasa) -> Tunggu part (boleh dilewati) -> Pengerjaan -> Selesai.
 * Selesai hanya dari Pengerjaan. Pengerjaan <-> Tunggu: kekurangan part baru
 * ketahuan saat dikerjakan. Tiket Express melompati Konfirmasi biaya
 * (EXPRESS_SKIP). Mundur (termasuk "buka lagi" dari Selesai) bukan langkah maju:
 * lihat `stepBackTarget` (L-72b, F-02.4).
 */
const TRANSITIONS: Record<ServiceStatus, ServiceStatus[]> = {
  diterima: ['diagnosa', 'konfirmasi', 'batal'],
  diagnosa: ['konfirmasi', 'batal'],
  konfirmasi: ['tunggu', 'pengerjaan', 'batal'],
  tunggu: ['pengerjaan', 'batal'],
  pengerjaan: ['tunggu', 'selesai', 'batal'],
  selesai: ['lunas', 'batal'],
  lunas: [],
  batal: [],
};

/** Tambahan khusus tiket Express: langsung ke Pengerjaan (persetujuan lisan). */
const EXPRESS_SKIP: Partial<Record<ServiceStatus, ServiceStatus[]>> = {
  diterima: ['pengerjaan'],
  diagnosa: ['pengerjaan'],
};

export function canTransition(from: ServiceStatus, to: ServiceStatus, express = false): boolean {
  return nextStatuses(from, express).includes(to);
}

export function nextStatuses(from: ServiceStatus, express = false): ServiceStatus[] {
  const base = TRANSITIONS[from] ?? [];
  const extra = express ? (EXPRESS_SKIP[from] ?? []) : [];
  if (extra.length === 0) return base;
  // Batal tetap terakhir: ia dipisah dari langkah kerja di pemilih tahap.
  return [...base.filter((s) => s !== 'batal'), ...extra, ...base.filter((s) => s === 'batal')];
}

/** Urutan tahap kerja, cermin service_stage_rank (0108). Lunas dan Batal di luar urutan. */
export const STAGE_ORDER: readonly ServiceStatus[] = ['diterima', 'diagnosa', 'konfirmasi', 'tunggu', 'pengerjaan', 'selesai'];

/**
 * Tahap terdekat sebelum `status` yang pernah dilalui tiket (ada di `passed`,
 * biasanya status dari riwayat), atau Diterima. null bila `status` bukan tahap
 * kerja atau sudah Diterima. Cermin service_previous_stage (0108).
 */
export function previousStage(status: ServiceStatus, passed: readonly string[]): ServiceStatus | null {
  const rank = STAGE_ORDER.indexOf(status);
  if (rank <= 0) return null;
  for (let i = rank - 1; i >= 0; i--) {
    const stage = STAGE_ORDER[i];
    if (stage === 'diterima' || passed.includes(stage)) return stage;
  }
  return null;
}

/**
 * Tahap tujuan bila tiket boleh dimundurkan pemakai ini, selain itu null (F-02.4,
 * P21): hanya Admin dan Pemilik, hanya dari Diagnosa sampai Selesai, hanya selama
 * unit belum diambil (Lunas dan Dibatalkan di luar urutan, jadi tak bisa).
 */
export function stepBackTarget(
  service: Pick<Service, 'status' | 'pickedUp'>,
  role: Role | null | undefined,
  history: readonly { status: string }[],
): ServiceStatus | null {
  if (role !== 'owner' && role !== 'admin') return null;
  if (service.pickedUp) return null;
  return previousStage(service.status, history.map((h) => h.status));
}

/**
 * Mundur sampai Konfirmasi biaya atau sebelumnya menghapus keputusan estimasi
 * tiket Biasa (P21.1); tiket Express tidak kehilangan persetujuan lisannya.
 * Cermin services_validate_estimate (0108).
 */
export function stepBackClearsDecision(
  service: Partial<Pick<Service, 'isExpress' | 'estimateDecision'>>,
  target: ServiceStatus,
): boolean {
  return !service.isExpress && !!service.estimateDecision && STAGE_ORDER.indexOf(target) <= STAGE_ORDER.indexOf('konfirmasi');
}

type FlowTicket = Pick<Service, 'status'> & Partial<Pick<Service, 'isExpress' | 'estimateDecision'>>;

/**
 * Kunci persetujuan (F-03.3, F-03.7): Pengerjaan dan Tunggu part hanya setelah
 * estimasi Disetujui, kecuali tiket Express. Mengembalikan kunci pesan bila
 * terkunci, null bila boleh. Cermin services_guard_integrity (0107).
 */
export function approvalBlocker(ticket: FlowTicket, to: ServiceStatus): TranslationKey | null {
  if (ticket.isExpress) return null;
  if (!['diterima', 'diagnosa', 'konfirmasi'].includes(ticket.status)) return null;
  if (to !== 'tunggu' && to !== 'pengerjaan') return null;
  return ticket.estimateDecision === 'disetujui' ? null : 'serviceFlow.needApproval';
}

/** Estimasi yang sudah Disetujui tidak bisa diubah (F-03.1); selisih ke biaya final. */
export function isEstimateLocked(ticket: Partial<Pick<Service, 'estimateDecision'>>): boolean {
  return ticket.estimateDecision === 'disetujui';
}

/** Keputusan estimasi hanya dicatat dan diganti selama tiket di Konfirmasi biaya. */
export function canDecideEstimate(ticket: Pick<Service, 'status'>): boolean {
  return ticket.status === 'konfirmasi';
}

/**
 * Pindah dari Konfirmasi biaya ke Pengerjaan atau Tunggu part sambil mencatat persetujuan (L-85):
 * tiket Biasa yang keputusannya belum Disetujui. Dialog Ubah status memintanya lewat centang
 * "Pelanggan setuju", lalu menulis keputusan dan tahap dalam DUA penulisan berurutan, karena server
 * (0107) hanya mengizinkan keputusan berubah selama tahap tetap Konfirmasi biaya.
 */
export function approvalOnMove(ticket: FlowTicket, to: ServiceStatus): boolean {
  return ticket.status === 'konfirmasi' && approvalBlocker(ticket, to) !== null;
}

export type QuickKey =
  | 'startDiagnosis'
  | 'submitEstimate'
  | 'approveWork'
  | 'approveWait'
  | 'reject'
  | 'resume'
  | 'waitParts';

export interface QuickAction {
  key: QuickKey;
  /** Tahap tujuan. null = hanya mencatat keputusan Ditolak (Teknisi tak boleh membatalkan). */
  target: ServiceStatus | null;
  /** Menulis keputusan Disetujui (nama dan waktu) sebelum tahap berpindah. */
  approve: boolean;
}

/**
 * Tombol satu ketukan di detail tiket (L-108, PRD F-03.8): satu langkah maju yang tak butuh isian
 * selain angka estimasi. Selesai, Lunas, dan Batal tetap dialog. "Pelanggan menolak" bagi Admin/Pemilik
 * hanya membuka dialog Batal. Daftar disaring oleh tabel transisi dan izin peran yang sama dengan dialog.
 * Tiket Express tak mendapat tombol (tak melewati Konfirmasi biaya); klaim garansi tak mengajukan estimasi.
 */
export function quickActions(
  ticket: FlowTicket & Partial<Pick<Service, 'warrantyClaimOf'>>,
  role: Role,
): QuickAction[] {
  if (ticket.isExpress) return [];
  const approved = ticket.estimateDecision === 'disetujui';
  const all: QuickAction[] = [];
  switch (ticket.status) {
    case 'diterima':
      all.push({ key: 'startDiagnosis', target: 'diagnosa', approve: false });
      break;
    case 'diagnosa':
      if (!ticket.warrantyClaimOf) all.push({ key: 'submitEstimate', target: 'konfirmasi', approve: false });
      break;
    case 'konfirmasi':
      all.push(
        { key: approved ? 'resume' : 'approveWork', target: 'pengerjaan', approve: !approved },
        { key: approved ? 'waitParts' : 'approveWait', target: 'tunggu', approve: !approved },
      );
      if (!approved) all.push({ key: 'reject', target: canSetStatus(role, 'batal') ? 'batal' : null, approve: false });
      break;
    case 'tunggu':
      all.push({ key: 'resume', target: 'pengerjaan', approve: false });
      break;
    case 'pengerjaan':
      all.push({ key: 'waitParts', target: 'tunggu', approve: false });
      break;
    default:
      break;
  }
  return all.filter((a) => {
    // Penolakan oleh Teknisi hanya dicatat, sekali.
    if (a.target === null) return ticket.estimateDecision !== 'ditolak';
    return canTransition(ticket.status, a.target) && canSetStatus(role, a.target);
  });
}

/**
 * Alasan batal dari riwayat: catatan entri Batal TERAKHIR, apa adanya (termasuk keterangan "Part
 * terpakai"). null bila tiket tak punya entri Batal, catatannya kosong, atau hanya label tahap.
 * Mengulang `service_cancel_reason` di migrasi 0120 (server mengisi kolom `cancel_reason` dari fungsi itu);
 * dipakai untuk mode lokal, yang membawa riwayat tetapi tak punya trigger.
 */
export function cancelReason(history: readonly Pick<ServiceHistoryEntry, 'status' | 'note'>[]): string | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.status !== 'batal') continue;
    const note = h.note.trim();
    return note && note !== STATUS_LABELS.batal ? note : null;
  }
  return null;
}

/**
 * Alasan batal yang tampil di daftar Servis (L-86). Daftar cloud tak memuat riwayat, jadi yang dibaca
 * kolom `cancel_reason` (0120); baris lokal memakai riwayat bila kolomnya belum ada. Kosong bila tiket
 * tak berstatus Batal atau tak punya alasan tertulis.
 */
export function serviceCancelReason(s: Pick<Service, 'status' | 'cancelReason' | 'history'>): string {
  if (s.status !== 'batal') return '';
  return s.cancelReason?.trim() || cancelReason(s.history ?? []) || '';
}

export interface EstimateReadout {
  key: TranslationKey;
  /** Nama pencatat dan waktunya, untuk kunci pesan yang memuat {name} dan {at}. */
  name: string;
  at: string | null;
  tone: 'pending' | 'approved' | 'rejected';
}

/**
 * Keterangan keputusan estimasi untuk panel Biaya (AFD F-03). null = tak ada
 * yang ditampilkan: belum sampai Konfirmasi biaya, atau tiket sudah dibatalkan
 * tanpa keputusan. Klaim garansi dan Express lahir Disetujui; tiket yang sudah
 * lewat Konfirmasi sebelum 0107 dicatat "Data lama".
 */
export function estimateReadout(
  s: Pick<Service, 'status' | 'warrantyClaimOf'> &
    Partial<Pick<Service, 'isExpress' | 'estimateDecision' | 'estimateDecidedAt' | 'estimateDecidedByName'>>,
): EstimateReadout | null {
  const name = (s.estimateDecidedByName ?? '').trim();
  const at = s.estimateDecidedAt ?? null;
  if (s.estimateDecision === 'disetujui') {
    if (s.warrantyClaimOf) return { key: 'estimateDecision.claim', name, at, tone: 'approved' };
    if (s.isExpress) return { key: 'estimateDecision.express', name, at, tone: 'approved' };
    if (name === 'Data lama') return { key: 'estimateDecision.legacy', name, at, tone: 'approved' };
    return { key: 'estimateDecision.approved', name, at, tone: 'approved' };
  }
  if (s.estimateDecision === 'ditolak') return { key: 'estimateDecision.rejected', name, at, tone: 'rejected' };
  if (s.status === 'konfirmasi') return { key: 'estimateDecision.pending', name: '', at: null, tone: 'pending' };
  return null;
}

/** Konfirmasi biaya tanpa keputusan lebih dari ini = perlu tindak lanjut (F-03.6). */
export const ESTIMATE_FOLLOW_UP_DAYS = 2;

export type FollowUpReason = 'undecided' | 'rejected';

/**
 * Tindak lanjut estimasi (F-03.6; teks di daftar Servis menyebut alasannya):
 * lebih dari 2 hari di Konfirmasi biaya tanpa keputusan, atau estimasi Ditolak
 * tetapi tiket belum dibatalkan. Umur memakai `updatedAt` (daftar tidak memuat
 * riwayat), sama dengan peringatan Beranda.
 */
export function followUpReason(
  ticket: FlowTicket & Pick<Service, 'updatedAt'>,
  now: number = Date.now(),
): FollowUpReason | null {
  if (ticket.status !== 'konfirmasi') return null;
  if (ticket.estimateDecision === 'ditolak') return 'rejected';
  if (ticket.estimateDecision === 'disetujui') return null;
  const age = now - Date.parse(ticket.updatedAt);
  return age > ESTIMATE_FOLLOW_UP_DAYS * 86_400_000 ? 'undecided' : null;
}

/**
 * Statuses an employee (non owner/admin) is NOT allowed to set. Only the
 * money-sensitive settlement (`lunas`) and the destructive cancellation
 * (`batal`) are owner/admin-only. Staff own the full work pipeline INCLUDING
 * `konfirmasi` (cost-estimate confirmation) — otherwise they'd be stuck at
 * `diagnosa`, whose only forward transitions are `konfirmasi`/`batal` (both
 * blocked), which also forced the Status modal into the DP-only screen.
 */
const RESTRICTED_FOR_STAFF: ServiceStatus[] = ['lunas', 'batal'];

/** Whether a role may move a ticket into a given status. */
export function canSetStatus(role: Role, status: ServiceStatus): boolean {
  if (role === 'owner' || role === 'admin') return true;
  return !RESTRICTED_FOR_STAFF.includes(status);
}

/**
 * Whether spareparts should be deducted from stock when entering a status.
 * NOTE: under immediate deduction (stock leaves the shelf the moment an
 * inventory line is ADDED), this path is a legacy fallback — it only fires for
 * lines still flagged `deducted:false` (e.g. data created before that change).
 * New lines arrive already `deducted:true`, so `computeStockDeduction` skips
 * them here and no double-deduction occurs.
 */
export function shouldDeductStock(status: ServiceStatus): boolean {
  // Selesai ikut: tiket bisa melompat ke Selesai tanpa lewat Pengerjaan.
  return status === 'pengerjaan' || status === 'selesai';
}

/**
 * Compute which spareparts still need deduction when a ticket reaches a
 * stock-affecting status. Returns the items to deduct (qty by itemId) and
 * the updated sparepart list with `deducted` flags set. Manual "modal dadakan"
 * lines (kind 'manual' / itemId null) are skipped — they have no stock.
 */
export function computeStockDeduction(
  spareparts: ServiceSparepart[],
  status: ServiceStatus,
): { deductions: { itemId: string; qty: number }[]; updated: ServiceSparepart[] } {
  if (!shouldDeductStock(status)) {
    return { deductions: [], updated: spareparts };
  }
  const deductions: { itemId: string; qty: number }[] = [];
  const updated = spareparts.map((sp) => {
    const isInventory = sp.kind !== 'manual' && sp.itemId != null;
    if (isInventory && !sp.deducted) {
      deductions.push({ itemId: sp.itemId as string, qty: sp.qty });
      return { ...sp, deducted: true };
    }
    return sp;
  });
  return { deductions, updated };
}

/**
 * Compute stock to RETURN to inventory when a ticket is cancelled: every
 * inventory line still flagged `deducted` is reversed (qty by itemId) and the
 * line is flipped to `deducted:false` so a re-cancel / further edit can't
 * double-restore. Manual lines have no stock and are skipped (their cash is
 * reversed separately via their linked Expense). Indeks di `consumed` = part
 * terpakai (terpasang/rusak): tidak kembali ke rak dan tetap `deducted`
 * (cermin cancel_service 0088).
 */
export function computeStockRestore(
  spareparts: ServiceSparepart[],
  consumed: ReadonlySet<number> = new Set(),
): { restorations: { itemId: string; qty: number }[]; updated: ServiceSparepart[] } {
  const restorations: { itemId: string; qty: number }[] = [];
  const updated = spareparts.map((sp, i) => {
    const isInventory = sp.kind !== 'manual' && sp.itemId != null;
    if (isInventory && sp.deducted && !consumed.has(i)) {
      restorations.push({ itemId: sp.itemId as string, qty: sp.qty });
      return { ...sp, deducted: false };
    }
    return sp;
  });
  return { restorations, updated };
}

/**
 * Selisih stok saat daftar sparepart tiket berubah. Stok yang dipegang tiket =
 * qty baris inventori yang `deducted`; delta > 0 kembali ke rak, delta < 0
 * diambil dari rak. Cermin dari RPC update_service_parts (0064).
 */
export function partsStockDelta(
  before: ServiceSparepart[],
  after: ServiceSparepart[],
): { itemId: string; delta: number }[] {
  const held = (parts: ServiceSparepart[]) => {
    const qty = new Map<string, number>();
    for (const sp of parts) {
      if (sp.kind === 'manual' || !sp.itemId || !sp.deducted) continue;
      qty.set(sp.itemId, (qty.get(sp.itemId) ?? 0) + sp.qty);
    }
    return qty;
  };
  const b = held(before);
  const a = held(after);
  return [...new Set([...b.keys(), ...a.keys()])]
    .map((itemId) => ({ itemId, delta: (b.get(itemId) ?? 0) - (a.get(itemId) ?? 0) }))
    .filter((d) => d.delta !== 0);
}

/** Diskon servis (0110); baris lama belum membawanya dan dibaca 0. */
export function discountOf(service: Pick<Service, 'discount'>): number {
  return service.discount ?? 0;
}

/**
 * Tagihan = biaya final dikurangi diskon (L-74). Sisa, pelunasan, piutang, laba, dan
 * nilai tiket Lunas semuanya memakai angka ini; biaya final sendiri tetap utuh.
 */
export function netCost(service: Pick<Service, 'finalCost' | 'discount'>): number {
  return Math.max(0, service.finalCost - discountOf(service));
}

/** Outstanding balance a customer still owes (final cost minus discount minus DP). */
export function outstandingBalance(
  service: Pick<Service, 'finalCost' | 'downPayment' | 'discount'>,
): number {
  return Math.max(0, netCost(service) - service.downPayment);
}

/**
 * Sisa tagihan yang ikut keluar bila unit tiket Selesai diserahkan sekarang (L-74b, P23.4):
 * > 0 berarti serah butuh alasan. Tiket Lunas (sisa 0), Dibatalkan (tak dikunci, P18.4), dan
 * unit yang sudah diserahkan tidak butuh alasan. Cermin services_validate_handover (0111).
 */
export function handoverDue(
  service: Pick<Service, 'status' | 'pickedUp' | 'finalCost' | 'downPayment' | 'discount'>,
): number {
  if (service.status !== 'selesai' || service.pickedUp) return 0;
  return outstandingBalance(service);
}

/** Unit tiket Selesai sudah diserahkan tetapi belum lunas: bahan kartu Beranda Pemilik (L-74b). */
export function isHandedUnpaid(
  service: Pick<Service, 'status' | 'pickedUp' | 'finalCost' | 'downPayment' | 'discount'>,
): boolean {
  return service.status === 'selesai' && service.pickedUp && outstandingBalance(service) > 0;
}

/** Diskon terbesar yang boleh: sisa tagihan sebelum diskon (biaya final dikurangi DP). */
export function discountLimit(service: Pick<Service, 'finalCost' | 'downPayment'>): number {
  return Math.max(0, service.finalCost - service.downPayment);
}

/**
 * Siapa dan kapan boleh memberi diskon: hanya Admin dan Pemilik, hanya selama tiket
 * Selesai (belum Lunas), dan setelah biaya final ada. Server menegakkan yang sama (0110).
 */
export function canGiveDiscount(
  role: Role | undefined,
  service: Pick<Service, 'status' | 'finalCost'>,
): boolean {
  return (role === 'owner' || role === 'admin') && service.status === 'selesai' && service.finalCost > 0;
}

/** Kunci pesan galat untuk nominal diskon, atau null bila sah. `limit` = `discountLimit`. */
export function discountError(amount: number, limit: number): 'discount.invalid' | 'discount.tooBig' | null {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(amount)) return 'discount.invalid';
  if (amount > limit) return 'discount.tooBig';
  return null;
}

/**
 * Total modal/cost for a service = sum of every cost line (inventory HPP +
 * ad-hoc "modal dadakan"). Used for the per-unit margin display.
 */
export function serviceModalTotal(spareparts: ServiceSparepart[]): number {
  return sparepartCost(spareparts);
}

/** Total sparepart cost (HPP) for margin calculations. */
export function sparepartCost(spareparts: ServiceSparepart[]): number {
  return spareparts.reduce((sum, sp) => sum + sp.costPrice * sp.qty, 0);
}

/** Catatan riwayat tanda ambil — konstanta, jadi `historyKind` bisa mengenalinya. */
export const PICKUP_NOTE = 'Barang diambil pelanggan';
export const UNPICK_NOTE = 'Tanda ambil dibatalkan';

/**
 * Jenis entri riwayat untuk ditampilkan. Tanda ambil tercatat sebagai `edit`
 * biasa, sehingga Log Teknisi menulis "Diperbarui" dan halaman lacak pelanggan "edit"
 * mentah; catatannya yang membedakan.
 */
export function historyKind(
  entry: Pick<ServiceHistoryEntry, 'status' | 'note'>,
): ServiceStatus | 'pickup' | 'unpickup' | 'edit' {
  if (entry.status !== 'edit') return entry.status;
  if (entry.note === PICKUP_NOTE) return 'pickup';
  if (entry.note === UNPICK_NOTE) return 'unpickup';
  return 'edit';
}

/**
 * Seperti `historyKind`, untuk layar staf: tanda ambil yang dicatat SESUDAH
 * tiket dibatalkan disebut Dikembalikan (L-73). Catatan tersimpannya sama, jadi
 * nota dan halaman lacak (yang memakai `historyKind`) tetap menulis Diambil.
 * Entri sebelum pembatalan (unit diambil lalu tiket dibatalkan) tetap Diambil.
 */
export function historyKindForStaff(
  entry: Pick<ServiceHistoryEntry, 'status' | 'note' | 'at'>,
  history: readonly Pick<ServiceHistoryEntry, 'status' | 'at'>[],
): ServiceStatus | 'pickup' | 'unpickup' | 'return' | 'unreturn' | 'edit' {
  const kind = historyKind(entry);
  if (kind !== 'pickup' && kind !== 'unpickup') return kind;
  const cancelledAt = history.find((h) => h.status === 'batal')?.at;
  if (!cancelledAt || entry.at < cancelledAt) return kind;
  return kind === 'pickup' ? 'return' : 'unreturn';
}

/** Estimated profit = tagihan (biaya final − diskon) − total modal (HPP parts + ad-hoc costs). */
export function serviceProfit(service: Pick<Service, 'finalCost' | 'spareparts' | 'discount'>): number {
  return service.finalCost - discountOf(service) - sparepartCost(service.spareparts);
}

/**
 * Biaya yang tetap ditanggung tiket batal: modal dadakan (uangnya sudah keluar)
 * dan part stok yang tetap terpakai (`deducted` — tidak kembali ke rak, 0088).
 */
export function heldCost(spareparts: ServiceSparepart[]): number {
  return sparepartCost(spareparts.filter((sp) => sp.kind === 'manual' || sp.deducted));
}

/**
 * DP yang ditahan toko saat tiket batal (mis. biaya diagnosa). Pemasukan DP-nya
 * tetap di Keuangan (0031), jadi inilah pendapatan tiket batal. null = tak
 * diketahui: tiket dibatalkan sebelum refund dicatat di riwayat (28 Sep 2026).
 */
export function retainedDownPayment(
  service: Pick<Service, 'status' | 'downPayment' | 'history'>,
): number | null {
  if (service.status !== 'batal') return null;
  if (!(service.downPayment > 0)) return 0;
  const entry = [...(service.history ?? [])].reverse().find((h) => h.status === 'batal');
  return typeof entry?.refund === 'number' ? Math.max(0, service.downPayment - entry.refund) : null;
}

/** Profit tiket batal = DP ditahan − biaya yang tetap ditanggung; null bila DP-nya tak diketahui. */
export function cancelledProfit(
  service: Pick<Service, 'status' | 'downPayment' | 'history' | 'spareparts'>,
): number | null {
  const kept = retainedDownPayment(service);
  return kept === null ? null : kept - heldCost(service.spareparts);
}

/**
 * Net wallet balance deltas when editing a manual "modal dadakan" line: refund
 * the old debit (+oldAmount to the old wallet) and apply the new debit
 * (−newAmount to the new wallet), netted per wallet so editing the amount on
 * the SAME wallet yields a single delta (e.g. 100k→150k on W1 = −50k), and a
 * no-op edit yields no entries. Pure → unit-testable; the UI applies the
 * returned map via `applyBalance`.
 */
export function walletDeltasForModalEdit(
  oldWalletId: string | null,
  oldAmount: number,
  newWalletId: string,
  newAmount: number,
): Map<string, number> {
  const delta = new Map<string, number>();
  if (oldWalletId) delta.set(oldWalletId, oldAmount);
  delta.set(newWalletId, (delta.get(newWalletId) ?? 0) - newAmount);
  // Drop zero-net entries so callers can skip no-op writes.
  for (const [wid, d] of delta) {
    if (d === 0) delta.delete(wid);
  }
  return delta;
}

/**
 * Canonical income description builders. Settlement & DP income rows are
 * matched by these exact strings (plus `serviceId`) when correcting the final
 * cost or refunding a cancelled ticket, so they MUST be produced here and
 * nowhere else — ad-hoc string literals would break matching silently.
 */
export function dpIncomeDescription(serviceNo: string): string {
  return `DP servis ${serviceNo}`;
}
export function settlementIncomeDescription(serviceNo: string): string {
  return `Pelunasan servis ${serviceNo}`;
}
/** Selisih Koreksi Biaya (0063): pemasukan bila biaya naik, pengeluaran bila turun. */
export function costCorrectionDescription(serviceNo: string): string {
  return `Koreksi biaya servis ${serviceNo}`;
}
/** Nomor servis dari deskripsi selisih Koreksi Biaya, atau null bila bukan baris koreksi. */
export function serviceNoFromCorrection(description: string): string | null {
  const prefix = costCorrectionDescription('');
  return description.startsWith(prefix) && description.length > prefix.length
    ? description.slice(prefix.length)
    : null;
}

/**
 * Income recorded at settlement ("lunas") = the amount still owed after any
 * down payment. Equivalent to `outstandingBalance` but on primitives, so the
 * settlement path can compute it without building a Service object. When DP
 * already covers the bill this is 0 → NO settlement income (avoids the legacy
 * `|| cost` double-count bug).
 */
export function settlementAmount(finalCost: number, downPayment: number, discount = 0): number {
  return Math.max(0, finalCost - discount - downPayment);
}

/** One leg of a split settlement payment: a wallet and the amount paid into it. */
export interface PaymentSplit {
  walletId: string;
  amount: number;
}

/** Sum of split amounts (ignores falsy amounts). */
export function splitTotal(splits: PaymentSplit[]): number {
  return splits.reduce((sum, p) => sum + (p.amount || 0), 0);
}

/** Keep only legs with a wallet assigned and a positive amount. */
export function normalizeSplits(splits: PaymentSplit[]): PaymentSplit[] {
  return splits.filter((p) => p.walletId && p.amount > 0);
}

/**
 * Validate that split payments exactly cover `target` at settlement. Returns an
 * error key (or null when valid). Pure → unit-testable; the UI maps the key to
 * a toast. A single-wallet payment is just a one-leg split.
 */
export function validateSplit(splits: PaymentSplit[], target: number): 'empty' | 'mismatch' | null {
  const clean = normalizeSplits(splits);
  if (clean.length === 0) return 'empty';
  if (splitTotal(clean) !== target) return 'mismatch';
  return null;
}

/** Whether a status is terminal (no further transitions). */
export function isTerminal(status: ServiceStatus): boolean {
  return TRANSITIONS[status]?.length === 0;
}

/**
 * Aksi cepat "tambah sparepart" di Daftar Servis: hanya tiket yang masih
 * dikerjakan. Tiket Lunas dan Batal tetap bisa dikoreksi dari detail (Lunas:
 * owner/admin), tempat panel biaya menunjukkan akibatnya pada tagihan dan profit.
 */
export function canQuickAddParts(status: ServiceStatus): boolean {
  return !isTerminal(status);
}

/**
 * Baris sparepart baru di ujung daftar. Baris inventori dicatat `deducted`
 * karena stoknya dipotong saat itu juga, jadi transisi ke Pengerjaan tidak
 * memotongnya lagi dan Batal mengembalikannya.
 */
export function withPartAdded(
  parts: ServiceSparepart[],
  line: ServiceSparepart,
): ServiceSparepart[] {
  return [...parts, { ...line, deducted: line.itemId ? true : line.deducted }];
}

/**
 * Biaya final sudah ditetapkan: part atau modal yang ditambah setelahnya tidak
 * menaikkan tagihan, jadi profit turun kecuali biayanya disesuaikan.
 */
export function finalCostLocked(service: Pick<Service, 'finalCost' | 'status'>): boolean {
  return service.finalCost > 0 && (service.status === 'selesai' || service.status === 'lunas');
}

export interface ModalDadakanInput {
  name: string;
  /** Jenis part (L-102): wajib di form; baris lama tanpa jenis tetap sah di server. */
  partType: string;
  amount: number;
  walletId: string;
}

/** Alasan modal dadakan belum bisa disimpan, atau null bila lengkap. */
export function modalDadakanIssue(input: ModalDadakanInput): TranslationKey | null {
  if (!input.name.trim()) return 'serviceDetail.modalNameRequired';
  if (!input.partType.trim()) return 'serviceDetail.modalPartTypeRequired';
  if (!(input.amount > 0)) return 'serviceDetail.modalAmountRequired';
  if (!input.walletId) return 'serviceDetail.modalWalletRequired';
  return null;
}

/** Keterangan pengeluaran yang terhubung, sama untuk catat baru dan ubah. */
export function modalExpenseDescription(serviceNo: string, name: string): string {
  return `Modal servis ${serviceNo} — ${name.trim()}`;
}

/**
 * Baris biaya modal dadakan: part yang dibeli di luar stok. Tanpa item
 * inventori, jadi tak memotong stok; harganya keluar dari wallet lewat
 * pengeluaran `expenseId`, yang dibalik bila baris ini dihapus.
 */
export function modalDadakanLine(input: ModalDadakanInput, expenseId: string): ServiceSparepart {
  return {
    itemId: null,
    name: input.name.trim(),
    qty: 1,
    costPrice: input.amount,
    sellPrice: 0,
    deducted: false,
    kind: 'manual',
    expenseId,
    walletId: input.walletId,
    partType: input.partType.trim(),
  };
}

/** Whether a ticket counts as "in progress" for dashboards. */
export function isActive(status: ServiceStatus): boolean {
  return !['lunas', 'batal'].includes(status);
}

/**
 * Masih dikerjakan: belum Selesai, Lunas, atau Batal. Tiket Selesai menunggu
 * bayar/ambil, bukan antrean kerja — dulu ikut `isActive`, sehingga satu tiket
 * Selesai terhitung "dalam proses" sekaligus "selesai".
 */
export function isUnfinished(status: ServiceStatus): boolean {
  return !['selesai', 'lunas', 'batal'].includes(status);
}

/** Tiket yang tampil di daftar & dashboard: yang diarsipkan disembunyikan. */
export function visibleServices<T extends Pick<Service, 'archived'>>(services: T[]): T[] {
  return services.filter((s) => !s.archived);
}

/** Kelebihan bayar ketika DP melebihi biaya final (0 bila tidak ada). */
export function overpaidAmount(finalCost: number, downPayment: number, discount = 0): number {
  return Math.max(0, downPayment - (finalCost - discount));
}

/** Deskripsi baku pengeluaran refund kelebihan DP (dicocokkan RPC 0062). */
export function overpaidRefundDescription(serviceNo: string): string {
  return `Refund kelebihan DP servis ${serviceNo}`;
}

/**
 * Status tempat unit sudah selesai dikerjakan dan menunggu pelanggan
 * mengambilnya: Selesai atau Lunas. Tiket Batal TIDAK termasuk: unitnya
 * dikembalikan, bukan diambil (P18.4, P22), dan punya kartu serta saringan
 * sendiri (`isAwaitingReturn`).
 */
export const AWAITING_PICKUP_STATUSES: ServiceStatus[] = ['selesai', 'lunas'];

/**
 * Unit selesai atau lunas yang belum diambil. Satu sumber untuk strip, saringan,
 * penanda daftar, dan kartu Beranda, supaya "menunggu diambil" berarti sama di
 * mana-mana. Pengambilan terlepas dari pembayaran: unit bisa lunas tetapi belum diambil.
 */
export function isAwaitingPickup(
  service: Pick<Service, 'status' | 'pickedUp'>,
): boolean {
  return !service.pickedUp && AWAITING_PICKUP_STATUSES.includes(service.status);
}

/** Tiket Dibatalkan yang unitnya belum dikembalikan ke pelanggan (L-73). */
export function isAwaitingReturn(service: Pick<Service, 'status' | 'pickedUp'>): boolean {
  return !service.pickedUp && service.status === 'batal';
}

/** Unit masih di konter: menunggu diambil atau menunggu dikembalikan. */
export function isUncollected(service: Pick<Service, 'status' | 'pickedUp'>): boolean {
  return isAwaitingPickup(service) || isAwaitingReturn(service);
}

/**
 * Nama tanda keluarnya unit: Dikembalikan untuk tiket Dibatalkan, Diambil untuk
 * yang lain. Hanya nama di layar staf; data tetap `pickedUp` (P18.4).
 */
export function handoverKind(service: Pick<Service, 'status'>): 'return' | 'pickup' {
  return service.status === 'batal' ? 'return' : 'pickup';
}

/**
 * Tuntas = lunas atau batal DAN barangnya sudah diambil. Tak ada lagi yang perlu
 * dikerjakan, ditagih, atau diserahkan, jadi tiket ini turun ke dasar daftar
 * Servis di bawah tiket yang masih menunggu sesuatu.
 */
export function isClosedOut(service: Pick<Service, 'status' | 'pickedUp'>): boolean {
  return service.pickedUp && (service.status === 'lunas' || service.status === 'batal');
}

/**
 * Latest warranty expiry across service & parts (null if neither set).
 * Used to decide overall coverage and to display "garansi s/d".
 */
export function warrantyEndDate(
  service: Pick<Service, 'warrantyServiceUntil' | 'warrantyPartsUntil'>,
): string | null {
  const dates = [service.warrantyServiceUntil, service.warrantyPartsUntil].filter(
    (d): d is string => !!d,
  );
  if (!dates.length) return null;
  return dates.reduce((a, b) => (a >= b ? a : b));
}

/**
 * Garansi sudah DITETAPKAN (termasuk "tanpa garansi") setelah tiket melewati
 * Selesai. Sebelum itu tanggal kosong berarti "belum ada", bukan "tanpa".
 */
export function warrantyDecided(service: Pick<Service, 'status'>): boolean {
  return service.status === 'selesai' || service.status === 'lunas';
}

/** Tetapkan garansi tiap part dari jumlah hari (`days[i]` milik part ke-i; 0 = tanpa garansi). */
export function applyPartWarranty(
  spareparts: ServiceSparepart[],
  days: number[],
  finishDate: string,
): ServiceSparepart[] {
  return spareparts.map((sp, i) => {
    const d = Math.max(0, Math.round(days[i] ?? 0));
    return { ...sp, warrantyDays: d, warrantyUntil: d > 0 ? addDays(finishDate, d) : null };
  });
}

/** Garansi part paling akhir, dipakai sebagai `warrantyPartsUntil` tiket (klaim, lacak lama). */
export function latestPartWarranty(spareparts: ServiceSparepart[]): string | null {
  return spareparts.reduce<string | null>(
    (latest, sp) => (sp.warrantyUntil && (!latest || sp.warrantyUntil > latest) ? sp.warrantyUntil : latest),
    null,
  );
}

/** Part yang garansinya sudah ditetapkan: nama + tanggal akhir (null = tanpa garansi). */
export function partWarranties(
  spareparts: ServiceSparepart[],
): { name: string; until: string | null }[] {
  return spareparts
    .filter((sp) => sp.warrantyDays != null)
    .map((sp) => ({ name: sp.name, until: sp.warrantyUntil ?? null }));
}

/** Whether any warranty (service or parts) is still valid on `today` (inclusive). */
export function isUnderWarranty(
  service: Pick<Service, 'warrantyServiceUntil' | 'warrantyPartsUntil'>,
  today: string,
): boolean {
  const end = warrantyEndDate(service);
  return end ? today <= end : false;
}

/**
 * Whether a warranty claim can be opened for this ticket: it must be settled
 * ("lunas"), still under warranty, and not itself a claim ticket.
 */
export function canClaimWarranty(
  service: Pick<
    Service,
    'status' | 'warrantyServiceUntil' | 'warrantyPartsUntil' | 'warrantyClaimOf'
  >,
  today: string,
): boolean {
  return (
    service.status === 'lunas' &&
    !service.warrantyClaimOf &&
    isUnderWarranty(service, today)
  );
}

export interface WarrantyExpiry {
  /** Jenis garansi yang berakhir paling akhir. */
  kind: 'jasa' | 'sparepart';
  /** Tanggal berakhirnya (YYYY-MM-DD). */
  date: string;
}

/**
 * Garansi yang SUDAH habis pada `today` (L-81, P18.30): jenis dan tanggal garansi yang berakhir paling
 * akhir (jasa, atau sparepart termasuk garansi per part). null bila tiket tak punya tanggal garansi
 * sama sekali ("tanpa garansi") atau masih ada garansi yang berjalan. Dipakai sebagai teks pengganti
 * tombol Klaim Garansi.
 */
export function warrantyExpiry(
  service: Pick<Service, 'warrantyServiceUntil' | 'warrantyPartsUntil'> & Partial<Pick<Service, 'spareparts'>>,
  today: string,
): WarrantyExpiry | null {
  const ends: WarrantyExpiry[] = [];
  if (service.warrantyServiceUntil) ends.push({ kind: 'jasa', date: service.warrantyServiceUntil.slice(0, 10) });
  if (service.warrantyPartsUntil) ends.push({ kind: 'sparepart', date: service.warrantyPartsUntil.slice(0, 10) });
  for (const sp of service.spareparts ?? []) {
    if (sp.warrantyDays != null && sp.warrantyUntil) ends.push({ kind: 'sparepart', date: sp.warrantyUntil.slice(0, 10) });
  }
  if (ends.length === 0) return null;
  // Terakhir menang; bila jasa dan sparepart berakhir sama, sparepart yang disebut (urutan masuk).
  const latest = ends.reduce((a, b) => (b.date >= a.date ? b : a));
  return latest.date < today ? latest : null;
}

/**
 * Bagian tiket yang masih bergaransi pada `today` — pilihan saat klaim.
 * Part dengan garansi per part memakai tanggalnya sendiri, part lama memakai
 * garansi part tiket. Cermin dari validasi create_warranty_claim (0065).
 */
export function claimableItems(
  service: Pick<Service, 'warrantyServiceUntil' | 'warrantyPartsUntil' | 'spareparts'>,
  today: string,
): ClaimItem[] {
  const items: ClaimItem[] = [];
  if (service.warrantyServiceUntil && service.warrantyServiceUntil >= today) {
    items.push({ kind: 'service', name: 'Jasa servis', until: service.warrantyServiceUntil });
  }
  for (const sp of service.spareparts) {
    const until = sp.warrantyDays != null ? sp.warrantyUntil : service.warrantyPartsUntil;
    if (!until || until < today) continue;
    if (items.some((i) => i.kind === 'part' && i.name === sp.name)) continue;
    items.push({ kind: 'part', name: sp.name, until });
  }
  return items;
}

/** Klaim garansi yang masih berjalan (belum Lunas/Batal) untuk tiket asli ini. */
export function openClaimFor<T extends Pick<Service, 'warrantyClaimOf' | 'status'>>(
  services: T[],
  originId: string,
): T | undefined {
  return services.find(
    (s) => s.warrantyClaimOf === originId && s.status !== 'lunas' && s.status !== 'batal',
  );
}

export const STATUS_LABELS: Record<ServiceStatus, string> = {
  diterima: 'Diterima',
  diagnosa: 'Diagnosa',
  konfirmasi: 'Konfirmasi Biaya',
  tunggu: 'Tunggu Sparepart',
  pengerjaan: 'Pengerjaan',
  selesai: 'Selesai',
  lunas: 'Lunas',
  batal: 'Dibatalkan',
};

/**
 * Satu peta nada status untuk semua halaman. Nada = apa yang diminta dari
 * pembacanya: abu = belum disentuh, info = sedang dikerjakan, warning =
 * menunggu orang lain, accent (cyan) = siap diambil pelanggan, success =
 * tuntas dan dibayar, danger = batal. Selesai dan Lunas dulu sama-sama hijau,
 * jadi rak "siap ambil" tak terbedakan dari tiket yang sudah tutup buku.
 */
export type StatusTone = 'neutral' | 'info' | 'warning' | 'accent' | 'success' | 'danger';

/**
 * Varian lencana dens-ui per status untuk halaman yang sudah dipindah (DBD
 * bagian 3): tahap berjalan biru, Konfirmasi Biaya amber, Tunggu Sparepart
 * kuning, Selesai dan Lunas hijau (P17.2), Dibatalkan merah muda. Halaman
 * FixMaster yang belum dipindah tetap memakai STATUS_TONE di bawah.
 */
export type StatusBadge = 'info' | 'highlight' | 'warning' | 'success' | 'destructive-soft';

export const STATUS_BADGE: Record<ServiceStatus, StatusBadge> = {
  diterima: 'info',
  diagnosa: 'info',
  konfirmasi: 'highlight',
  tunggu: 'warning',
  pengerjaan: 'info',
  selesai: 'success',
  lunas: 'success',
  batal: 'destructive-soft',
};

export const STATUS_TONE: Record<ServiceStatus, StatusTone> = {
  diterima: 'neutral',
  diagnosa: 'info',
  konfirmasi: 'warning',
  tunggu: 'warning',
  pengerjaan: 'info',
  selesai: 'accent',
  lunas: 'success',
  batal: 'danger',
};

/**
 * Alasan tiket belum boleh dihapus, atau null bila bersih (migrasi 0101).
 * Cermin syarat `delete_service_ticket` di server: tiket yang memegang uang,
 * sparepart, pembelian luar, atau klaim garansi harus lewat Batal supaya kas
 * dan stok dibalik oleh jalur yang sudah teruji. Server tetap penegaknya; ia
 * juga memeriksa pemasukan bertaut yang tidak terlihat dari baris tiket.
 */
export function serviceDeleteBlocker(
  service: Pick<Service, 'status' | 'downPayment' | 'spareparts'>,
  hasWarrantyClaims: boolean,
): TranslationKey | null {
  if (service.status === 'lunas') return 'serviceDelete.blockedLunas';
  if ((service.downPayment ?? 0) > 0) return 'serviceDelete.blockedPaid';
  if ((service.spareparts ?? []).length > 0) return 'serviceDelete.blockedParts';
  if (hasWarrantyClaims) return 'serviceDelete.blockedClaim';
  return null;
}
