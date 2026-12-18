import { useState } from 'react';
import { Banknote, ChevronRight, LoaderCircle, Plus, TriangleAlert, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/dens/alert';
import { Badge } from '@/components/dens/badge';
import { Button } from '@/components/dens/button';
import { ConfirmDialog } from '@/components/dens/confirm-dialog';
import { Checkbox } from '@/components/dens/checkbox';
import { Field } from '@/components/dens/field';
import { FormDialog } from '@/components/dens/form-dialog';
import { SelectBox } from '@/components/dens/select-box';
import { TextInput } from '@/components/dens/text-input';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { walletsForOutlet } from '@/lib/business/finance';
import { PartWarrantyFields, WarrantyPresets } from './PartWarrantyFields';
import { ZeroCostReasonDialog } from './ZeroCostReasonDialog';
import { repository } from '@/data';
import { saveServiceParts } from '@/data/serviceParts';
import { useCollection } from '@/hooks/useCollection';
import { useServiceHistory } from '@/hooks/useServiceHistory';
import {
  settleService,
  cancelService,
  recordDownPayment,
  correctServiceCost,
} from '@/data/supabase-client';
import { fmtRp, fmtRpInput, parseRpInput, EMPTY_VALUE } from '@/lib/format';
import { fmtDate, addDays, localDateStr, localDateOf } from '@/lib/time';
import { newId } from '@/lib/id';
import {
  nextStatuses,
  canSetStatus,
  computeStockDeduction,
  computeStockRestore,
  isTerminal,
  STATUS_LABELS,
  STATUS_BADGE,
  outstandingBalance,
  settlementAmount,
  discountOf,
  discountLimit,
  normalizeSplits,
  validateSplit,
  settlementIncomeDescription,
  dpIncomeDescription,
  applyPartWarranty,
  latestPartWarranty,
  overpaidAmount,
  overpaidRefundDescription,
  costCorrectionDescription,
} from '@/lib/business/services';
import type { PaymentSplit, StatusBadge } from '@/lib/business/services';
import { applyBalance } from '@/lib/business/finance';
import { logActivity } from '@/lib/activity';
import { toast } from '@/stores/toast';
import { getWarrantyServiceDays, getWarrantyPartsDays, getWarrantyPresets } from '@/config/orgConfig';
import { getLastExpenseWallet, setLastExpenseWallet } from '@/config/orgConfig';
import { useSessionStore } from '@/stores/session';
import { isCloudMode } from '@/stores/demo';
import type { Service, ServiceStatus } from '@/data/types';
import { interpolate } from '@/lib/business/notify';
import type { TranslationKey } from '@/i18n';
import { PICKUP_NOTE, approvalBlocker, approvalOnMove, canDecideEstimate } from '@/lib/business/services';
import { canSeeCustomerPhone } from '@/lib/business/staffAccess';
import { ZERO_REASON_MAX, cleanZeroReason, correctsToZero, settlesAtZero } from '@/lib/business/zeroCost';
import { waOfferAfterStatus } from '@/lib/business/waLog';
import type { WaTemplateKey } from '@/lib/business/notify';
import { historyKindForStaff } from '@/lib/business/services';

/** Sub-actions this modal hosts. It is the single hub for all financial input. */
type Mode = 'status' | 'dp' | 'koreksi';

interface StatusModalProps {
  open: boolean;
  onClose: () => void;
  service: Service | null;
  onSaved: () => void;
  /** Which sub-action to open on. Falls back to the first available. */
  initialMode?: Mode;
  /**
   * "Serahkan unit": buka langsung di Lunas dengan "tandai diambil" menyala.
   * Hanya berlaku saat tiket Selesai dan pemakai boleh melunasi.
   */
  handover?: boolean;
  /** Buka langsung di tujuan ini bila boleh bagi peran itu ("Pelanggan menolak" membuka Batal, L-108). */
  initialTarget?: ServiceStatus;
  /**
   * Dipanggil setelah status tersimpan bila tahap yang dicapai punya pesan WhatsApp untuk pelanggan
   * (L-85, `waOfferAfterStatus`). Hanya bagi yang boleh melihat nomor pelanggan; Teknisi tak pernah memicunya.
   */
  onOfferWa?: (template: WaTemplateKey) => void;
}

const MODE_LABELS: Record<Mode, TranslationKey> = {
  status: 'serviceStatus.modeStatus',
  dp: 'serviceStatus.modeDp',
  koreksi: 'serviceStatus.modeCorrect',
};

export function StatusModal({
  open,
  onClose,
  service,
  onSaved,
  initialMode = 'status',
  handover = false,
  initialTarget,
  onOfferWa,
}: StatusModalProps) {
  const me = useSessionStore((s) => s.currentEmployee);
  const role = me?.role ?? 'karyawan';
  const isManager = role === 'owner' || role === 'admin';
  const { data: allWallets } = useCollection('wallets');
  // Uang tiket masuk/keluar lewat wallet cabang tiketnya atau wallet bersama (0095).
  const wallets = walletsForOutlet(allWallets, service?.outletId ?? null);
  const history = useServiceHistory(service);

  const [mode, setMode] = useState<Mode>('status');
  // Status sub-action
  const [target, setTarget] = useState<ServiceStatus | ''>('');
  const [finalCost, setFinalCost] = useState('');
  const [note, setNote] = useState('');
  // Penanganan: tindakan perbaikan, wajib saat Selesai; tampil di daftar Servis.
  const [handling, setHandling] = useState('');
  const [warrantyService, setWarrantyService] = useState('');
  // Garansi per sparepart (hari), sejajar indeks service.spareparts; 0 = tanpa garansi.
  const [partDays, setPartDays] = useState<string[]>([]);
  const [confirmZeroCost, setConfirmZeroCost] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const t = useT();
  // Settlement payment legs ("split payment"): each leg = wallet + amount.
  // A single-wallet payment is just one leg.
  const [splits, setSplits] = useState<{ walletId: string; amount: string }[]>([]);
  // DP sub-action
  const [dpAmount, setDpAmount] = useState('');
  const [dpWalletId, setDpWalletId] = useState('');
  // Cancel ("batal") sub-action: optional partial DP refund.
  const [refundAmount, setRefundAmount] = useState('');
  const [refundWalletId, setRefundWalletId] = useState('');
  // Batal tapi pelanggan membayar biaya pengecekan (0097): masuk sebagai DP,
  // jadi terbaca "DP ditahan" = pendapatan tiket batal.
  const [feeAmount, setFeeAmount] = useState('');
  const [feeWalletId, setFeeWalletId] = useState('');
  // Servis ditunggu: Selesai sekaligus Lunas & diambil, satu kali Terapkan.
  const [express, setExpress] = useState(false);
  // Diterapkan setelah helper di bawah terdefinisi (render berikutnya).
  const [pendingHandover, setPendingHandover] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<ServiceStatus | ''>('');
  // Persetujuan pelanggan atas estimasi, dicentang saat pindah dari Konfirmasi biaya (L-85).
  const [approved, setApproved] = useState(false);
  // Batal: indeks part stok yang terpakai (tidak dikembalikan ke rak).
  const [consumedParts, setConsumedParts] = useState<ReadonlySet<number>>(new Set());
  // Koreksi sub-action
  const [correctAmount, setCorrectAmount] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [correctWalletId, setCorrectWalletId] = useState('');

  const [busy, setBusy] = useState(false);

  // Available sub-actions depend on status + role.
  const allowed = service ? nextStatuses(service.status, !!service.isExpress).filter((s) => canSetStatus(role, s)) : [];
  const canDp = service ? !isTerminal(service.status) : false;
  const canKoreksi = service ? service.status === 'lunas' && isManager : false;
  const modes: Mode[] = [];
  if (allowed.length > 0) modes.push('status');
  if (canDp) modes.push('dp');
  if (canKoreksi) modes.push('koreksi');
  // Staff on a closed-but-unpaid unit (e.g. "selesai") can't change status —
  // settlement is owner/admin-only — so the modal lands on DP-only. Surface a
  // note so the DP form doesn't feel like a wrong turn from "Update Status".
  const staffDpOnly = !isManager && allowed.length === 0 && canDp;

  const defaultWallet = () => {
    const last = getLastExpenseWallet();
    return wallets.some((w) => w.id === last) ? last : wallets[0]?.id ?? '';
  };

  // Reset once per open (edge-triggered) so reopening always starts fresh.
  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && service) {
      const startMode = modes.includes(initialMode) ? initialMode : modes[0] ?? 'status';
      setMode(startMode);
      setTarget('');
      setFinalCost(service.finalCost ? fmtRpInput(String(service.finalCost)) : '');
      setNote('');
      setApproved(false);
      setHandling('');
      setWarrantyService('');
      setPartDays(service.spareparts.map((p) => (p.warrantyDays != null ? String(p.warrantyDays) : '')));
      setConfirmZeroCost(false);
      setConfirmCancel(false);
      setSplits([]);
      setDpAmount('');
      setDpWalletId(defaultWallet());
      setRefundAmount('');
      setRefundWalletId(defaultWallet());
      setFeeAmount('');
      setFeeWalletId(defaultWallet());
      setConsumedParts(new Set());
      setExpress(false);
      setPendingHandover(handover && service.status === 'selesai' && canSetStatus(role, 'lunas'));
      setPendingTarget(initialTarget && allowed.includes(initialTarget) ? initialTarget : '');
      setCorrectAmount(service.finalCost ? fmtRpInput(String(service.finalCost)) : '');
      setCorrectReason('');
      setCorrectWalletId(defaultWallet());
    }
  }

  if (!service) return null;

  const needsCost = target === 'konfirmasi' || target === 'selesai' || target === 'lunas';
  // Pindah dari Konfirmasi biaya sekaligus mencatat persetujuan (L-85): centang wajib.
  const needsApproval = !!target && approvalOnMove(service, target);
  // Teknisi tak boleh membatalkan, jadi penolakan estimasi hanya bisa dicatat; Admin/Pemilik membatalkan.
  const canRecordReject =
    service.status === 'konfirmasi' && !service.isExpress && service.estimateDecision !== 'ditolak' && !allowed.includes('batal');
  // Tiket klaim tidak memberi garansi baru — yang berlaku tetap garansi tiket asli.
  const needsWarranty = target === 'selesai' && !service.warrantyClaimOf;
  // Cancellation must say why. Completion documents what was done in its own
  // required "Penanganan" field, so its note is optional like everywhere else.
  const noteRequired = target === 'batal';
  const needsHandling = target === 'selesai';
  // Tanpa garansi boleh (mis. unit kena air), tetapi tampak sebelum disimpan, bukan lewat popup kedua (L-108).
  const noWarrantyNow =
    needsWarranty &&
    Math.round(Number(warrantyService) || 0) <= 0 &&
    service.spareparts.every((_, i) => Math.round(Number(partDays[i]) || 0) <= 0);
  // Pelunasan terjadi di modal ini: Lunas biasa, atau Selesai + "langsung lunas".
  // "Langsung lunas & diambil": dari Selesai (servis ditunggu), atau saat
  // melunasi unit yang belum diambil — keduanya berakhir di panel serah unit.
  // Saklar di tahap Selesai hanya untuk tiket Express (P20.1); serah unit dari Lunas semua jenis.
  const canExpress =
    (target === 'selesai' && !!service.isExpress && canSetStatus(role, 'lunas')) ||
    (target === 'lunas' && !service.pickedUp);
  const paying = target === 'lunas' || (target === 'selesai' && canExpress && express);
  const warrantyPresets = getWarrantyPresets();
  // Part stok yang masih dipegang tiket — yang bisa dipilih nasibnya saat Batal.
  const heldParts = service.spareparts
    .map((part, index) => ({ part, index }))
    .filter(({ part }) => part.kind !== 'manual' && part.itemId != null && part.deducted);
  const walletOptions = wallets.map((w) => ({ value: w.id, label: w.name }));

  // Diskon (L-74) mengurangi tagihan; Ubah Status tidak mengubahnya, hanya memperhitungkannya.
  const discount = discountOf(service);
  // Amount still owed at settlement given the (possibly edited) final cost.
  const settleDue = settlementAmount(parseRpInput(finalCost) || service.finalCost, service.downPayment, discount);
  // DP melebihi biaya final (mis. DP 300rb, biaya ternyata 250rb).
  const effectiveCost = parseRpInput(finalCost) || service.finalCost;
  const lunasExcess = effectiveCost > 0 ? overpaidAmount(effectiveCost, service.downPayment, discount) : 0;
  // Koreksi: + diterima ke wallet, − dikembalikan dari wallet.
  const correctDelta = correctAmount.trim() ? parseRpInput(correctAmount) - service.finalCost : 0;

  // Satu kaki pembayaran senilai sisa tagihan (kasus umum) + tawaran refund
  // penuh bila DP melebihi biaya; bisa dipecah/dikurangi dari sana.
  const seedPayment = (costInput: string) => {
    const cost = parseRpInput(costInput) || service.finalCost;
    const due = settlementAmount(cost, service.downPayment, discount);
    setSplits([{ walletId: defaultWallet(), amount: due > 0 ? fmtRpInput(String(due)) : '' }]);
    const excess = overpaidAmount(cost, service.downPayment, discount);
    if (excess > 0) {
      setRefundAmount(fmtRpInput(String(excess)));
      setRefundWalletId((w) => w || defaultWallet());
    }
  };

  const onTargetChange = (next: ServiceStatus | '') => {
    setTarget(next);
    setExpress(false);
    setApproved(false);
    // Batal dari Konfirmasi biaya paling sering karena estimasi ditolak: alasannya terisi, boleh disunting.
    // Isian otomatis itu dibuang lagi bila tujuan berganti, supaya tak terbawa ke catatan tahap lain.
    const autoNote = t('estimateDecision.cancelNote');
    if (next === 'batal' && service.status === 'konfirmasi' && !service.isExpress) {
      setNote((v) => (v.trim() ? v : autoNote));
    } else {
      setNote((v) => (v === autoNote ? '' : v));
    }
    if (next === 'selesai') {
      setWarrantyService((v) => (v === '' ? String(getWarrantyServiceDays()) : v));
      setPartDays((prev) =>
        // Garansi bawaan item inventori (0067) lebih dulu, lalu garansi part toko.
        service.spareparts.map((p, i) => (prev[i] ? prev[i] : String(p.defaultWarrantyDays ?? getWarrantyPartsDays()))),
      );
    }
    if (next === 'lunas') seedPayment(finalCost);
    if (next === 'batal' && service.downPayment > 0) {
      // Default to refunding the full DP; the owner can lower it (the shop keeps
      // the difference, e.g. a diagnosis fee) or zero it out.
      setRefundAmount(fmtRpInput(String(service.downPayment)));
    }
  };

  if (pendingHandover) {
    setPendingHandover(false);
    onTargetChange('lunas');
    setExpress(true);
  }
  if (pendingTarget) {
    setPendingTarget('');
    onTargetChange(pendingTarget);
  }

  // --- Split payment editing helpers (UI-local) ---
  const setSplitWallet = (i: number, walletId: string) =>
    setSplits((prev) => prev.map((s, idx) => (idx === i ? { ...s, walletId } : s)));
  const setSplitAmount = (i: number, amount: string) =>
    setSplits((prev) => prev.map((s, idx) => (idx === i ? { ...s, amount: fmtRpInput(amount) } : s)));
  const addSplit = () => setSplits((prev) => [...prev, { walletId: defaultWallet(), amount: '' }]);
  const removeSplit = (i: number) => setSplits((prev) => prev.filter((_, idx) => idx !== i));
  const splitsAsNumbers = (): PaymentSplit[] =>
    splits.map((s) => ({ walletId: s.walletId, amount: parseRpInput(s.amount) }));
  const splitPaid = splitsAsNumbers().reduce((sum, s) => sum + s.amount, 0);

  // ---- Sub-action: catat estimasi ditolak (Teknisi, L-85) ----
  // Tahap tetap Konfirmasi biaya; Admin atau Pemilik membatalkannya dari kartu "perlu tindakan" Beranda (F-03.4).
  const recordRejection = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const fresh = (await repository.get('services', service.id)) ?? service;
      if (!canDecideEstimate(fresh)) throw new Error(t('serviceStatus.staleTicket'));
      await repository.patch('services', service.id, {
        estimateDecision: 'ditolak',
        estimateDecidedAt: now,
        estimateDecidedBy: me?.id ?? null,
        estimateDecidedByName: me?.name ?? '',
        updatedAt: now,
        history: [
          ...(fresh.history ?? []),
          {
            at: now,
            status: 'edit' as const,
            by: me?.id ?? '',
            byName: me?.name ?? '',
            note: t('estimateDecision.historyRejected'),
            internal: true,
          },
        ],
      });
      toast.success(t('estimateDecision.saved'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('estimateDecision.failed'));
    } finally {
      setBusy(false);
    }
  };

  // ---- Sub-action: change status ----
  const applyStatus = async (opts?: { zeroCostOk?: boolean; zeroReason?: string }) => {
    if (!target) return toast.warning(t('serviceStatus.targetRequired'));
    if (noteRequired && !note.trim()) {
      return toast.warning(interpolate(t('serviceStatus.noteRequired'), { status: t(`statusLabel.${target}`) }));
    }
    if (needsHandling && !handling.trim()) {
      return toast.warning(t('serviceStatus.handlingRequired'));
    }
    if (needsApproval && !approved) return toast.warning(t('serviceStatus.approvalRequired'));
    const svcDays = Math.max(0, Math.round(Number(warrantyService) || 0));
    const partsDays = service.spareparts.map((_, i) => Math.max(0, Math.round(Number(partDays[i]) || 0)));
    const cost = needsCost ? parseRpInput(finalCost) : service.finalCost;
    // Rp 0 boleh (mis. digratiskan), tapi harus disengaja — kecuali tiket klaim garansi. Saat
    // pelunasan, dialognya juga meminta alasan tertulis (L-101) dan tak bisa lanjut tanpa itu;
    // server (0123) menolak pelunasan Rp 0 tanpa entri alasan.
    const zeroReason = settlesAtZero({ cost, paying, warrantyClaimOf: service.warrantyClaimOf })
      ? cleanZeroReason(opts?.zeroReason)
      : '';
    if (needsCost && cost === 0 && !service.warrantyClaimOf && !opts?.zeroCostOk) {
      setConfirmZeroCost(true);
      return;
    }
    // Biaya final yang diubah di sini tak boleh membuat diskon yang sudah ada tak muat lagi.
    if (paying && discount > discountLimit({ finalCost: cost, downPayment: service.downPayment })) {
      return toast.warning(
        interpolate(t('discount.tooBig'), { amount: fmtRp(discountLimit({ finalCost: cost, downPayment: service.downPayment })) }),
      );
    }
    const settle = settlementAmount(cost, service.downPayment, discount);
    if (paying && settle > 0) {
      const err = validateSplit(splitsAsNumbers(), settle);
      if (err === 'empty') return toast.warning(t('serviceStatus.paymentRequired'));
      if (err === 'mismatch')
        return toast.warning(interpolate(t('serviceStatus.paymentMismatch'), { paid: fmtRp(splitPaid), due: fmtRp(settle) }));
    }
    // Kelebihan DP dikembalikan saat pelunasan, bukan hilang diam-diam.
    const excess = paying ? overpaidAmount(cost, service.downPayment, discount) : 0;
    const excessRefund = excess > 0 ? parseRpInput(refundAmount) : 0;
    if (excessRefund > excess) {
      return toast.warning(interpolate(t('serviceStatus.refundTooBig'), { amount: fmtRp(excess) }));
    }
    if (excessRefund > 0 && !refundWalletId) return toast.warning(t('serviceStatus.refundWalletRequired'));
    setBusy(true);
    const now = new Date().toISOString();
    try {
      // Modal bisa lama terbuka. Bila tiket berubah di perangkat lain sejak itu
      // (status, DP, sparepart), angka di form ini sudah tidak berlaku.
      const fresh = await repository.get('services', service.id);
      if (
        fresh &&
        (fresh.status !== service.status ||
          (fresh.estimateDecision ?? null) !== (service.estimateDecision ?? null) ||
          fresh.downPayment !== service.downPayment ||
          JSON.stringify(fresh.spareparts) !== JSON.stringify(service.spareparts))
      ) {
        throw new Error(t('serviceStatus.staleTicket'));
      }
      const { deductions, updated } = computeStockDeduction(service.spareparts, target);
      // Baris lama yang belum dipotong: stok & tanda `deducted` ditulis bersama (0064).
      if (deductions.length) await saveServiceParts(service, updated);

      const finishDate = localDateStr();
      const warrantyServiceUntil = needsWarranty
        ? (svcDays > 0 ? addDays(finishDate, svcDays) : null)
        : service.warrantyServiceUntil;
      // Garansi per part ditetapkan saat Selesai; tanggal tiket = part paling akhir.
      const partsWithWarranty = needsWarranty
        ? applyPartWarranty(updated, partsDays, finishDate)
        : updated;
      const warrantyPartsUntil = needsWarranty
        ? latestPartWarranty(partsWithWarranty)
        : service.warrantyPartsUntil;

      // Persetujuan yang dicentang di dialog ini dicatat di riwayat internal (tak tampil di halaman lacak).
      const baseHistory = needsApproval
        ? [
            ...(service.history ?? []),
            {
              at: now,
              status: 'edit' as const,
              by: me?.id ?? '',
              byName: me?.name ?? '',
              note: t('estimateDecision.historyApproved'),
              internal: true,
            },
          ]
        : (service.history ?? []);
      // Alasan biaya Rp 0 (L-101): entri internal TERAKHIR sesudah entri tahap, supaya server (0123)
      // menemukannya di `history[-1]`. Express menaruhnya sesudah entri Lunas (`settleHistory`).
      const zeroEntry = zeroReason
        ? {
            at: now,
            status: 'edit' as const,
            by: me?.id ?? '',
            byName: me?.name ?? '',
            note: interpolate(t('serviceStatus.zeroHistoryNote'), { reason: zeroReason }),
            internal: true,
            reason: zeroReason,
          }
        : null;
      const changes = {
        status: target,
        finalCost: cost,
        warrantyServiceUntil,
        warrantyPartsUntil,
        spareparts: partsWithWarranty,
        updatedAt: now,
        // Penanganan disimpan di kolomnya sendiri (0059, `completion_note`), supaya
        // tabel Servis bisa menampilkannya tanpa memuat riwayat.
        completionNote: needsHandling ? handling.trim() : service.completionNote,
        history: [
          ...baseHistory,
          {
            at: now,
            status: target,
            by: me?.id ?? '',
            byName: me?.name ?? '',
            // Riwayat staf memuat penanganannya. Halaman lacak pelanggan hanya mendapat tahap dan waktu:
            // server menyaring catatan ini sebelum mengirim (0114, L-77).
            note:
              [
                needsHandling ? handling.trim() : '',
                note.trim(),
                target === 'batal' && consumedParts.size > 0
                  ? `Part terpakai: ${[...consumedParts].map((i) => service.spareparts[i]?.name).join(', ')}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ') || STATUS_LABELS[target],
            internal: false,
            ...(target === 'batal'
              ? { refund: service.downPayment > 0 ? Math.min(parseRpInput(refundAmount), service.downPayment) : 0 }
              : {}),
          },
          ...(zeroEntry && !(express && paying) ? [zeroEntry] : []),
        ],
      } satisfies Partial<Service>;
      const updatedService: Service = { ...service, ...changes };
      // Cloud: pelunasan & pembatalan ditulis SELURUHNYA oleh RPC dalam satu
      // transaksi (status, biaya final, riwayat, uang, stok — 0061). Dulu status
      // disimpan lebih dulu, sehingga RPC yang gagal meninggalkan tiket Lunas
      // tanpa pemasukan atau Batal tanpa stok kembali, dan tak bisa diulang.
      // Demo memakai adapter di memori, jadi ikut jalur lokal.
      const cloud = isCloudMode();
      // Hanya kolom yang diubah modal ini — DP tidak pernah ikut dikirim.
      if (needsApproval) {
        // Server (0107) menolak keputusan dan tahap berubah dalam satu penulisan: keputusan lebih dulu,
        // tahap tetap Konfirmasi biaya. Bila penulisan tahap gagal, tiket tinggal Disetujui di Konfirmasi
        // biaya (keadaan sah), jadi centang tak perlu diulang.
        await repository.patch('services', service.id, {
          estimateDecision: 'disetujui',
          estimateDecidedAt: now,
          estimateDecidedBy: me?.id ?? null,
          estimateDecidedByName: me?.name ?? '',
          updatedAt: now,
          history: baseHistory,
        });
      }
      if (!(cloud && (target === 'lunas' || target === 'batal'))) {
        await repository.patch('services', service.id, changes);
      }

      // Settle ("lunas"): book income for the bill still owed after DP, split
      // across one or more wallets. Cloud uses the atomic settle_service RPC
      // (member-allowed) with ALL legs — also when DP covers the bill (no legs),
      // so the status change itself is validated server-side; local mirrors it
      // per-leg directly. Income tagged to the service's outlet.
      // Servis ditunggu: tiket baru saja disimpan Selesai di atas, lalu dilunasi
      // di sini lewat jalur yang sama dengan Lunas biasa.
      const settleHistory = express && paying
        ? [
            ...changes.history,
            { at: now, status: 'lunas' as const, by: me?.id ?? '', byName: me?.name ?? '', note: STATUS_LABELS.lunas, internal: false },
            ...(zeroEntry ? [zeroEntry] : []),
          ]
        : changes.history;
      if (paying && (settle > 0 || cloud)) {
        const legs = settle > 0 ? normalizeSplits(splitsAsNumbers()) : [];
        if (cloud) {
          await settleService({
            orgId: service.orgId,
            serviceId: service.id,
            payments: legs,
            history: settleHistory,
            outletId: service.outletId,
            finalCost: cost,
            ...(excessRefund > 0 ? { refundAmount: excessRefund, refundWalletId } : {}),
          });
        } else {
          for (const leg of legs) {
            const wallet = wallets.find((w) => w.id === leg.walletId);
            if (!wallet) continue;
            await repository.put('incomes', {
              id: newId(),
              orgId: service.orgId,
              outletId: service.outletId,
              date: localDateStr(),
              category: 'Servis',
              amount: leg.amount,
              walletId: wallet.id,
              description: settlementIncomeDescription(service.serviceNo),
              serviceId: service.id,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            });
            await repository.put('wallets', applyBalance(wallet, leg.amount));
          }
        }
        if (legs[0]) setLastExpenseWallet(legs[0].walletId);
      }
      if (express && paying) {
        if (!cloud) await repository.patch('services', service.id, { status: 'lunas', history: settleHistory, updatedAt: now });
        await repository.patch('services', service.id, {
          pickedUp: true,
          pickedUpAt: now,
          updatedAt: now,
          history: [
            ...settleHistory,
            { at: now, status: 'edit', by: me?.id ?? '', byName: me?.name ?? '', note: PICKUP_NOTE, internal: false },
          ],
        });
      }
      // Lokal/demo: refund kelebihan DP sebagai pengeluaran (cloud: di RPC yang sama).
      if (!cloud && excessRefund > 0) {
        const wallet = wallets.find((w) => w.id === refundWalletId);
        if (wallet) {
          await repository.put('expenses', {
            id: newId(),
            orgId: service.orgId,
            outletId: service.outletId,
            date: localDateStr(),
            category: 'Refund Servis',
            amount: excessRefund,
            walletId: wallet.id,
            description: overpaidRefundDescription(service.serviceNo),
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
          await repository.put('wallets', applyBalance(wallet, -excessRefund));
        }
      }

      // Cancel ("batal"): give back deducted stock AND optionally refund a CHOSEN
      // part of the DP. Cloud uses the atomic cancel_service RPC (member-allowed).
      // Refund model (0031): the DP income is KEPT; the refunded portion is booked
      // as an expense — local mirrors that so reports match across modes.
      if (target === 'batal') {
        const refund = service.downPayment > 0 ? Math.min(parseRpInput(refundAmount), service.downPayment) : 0;
        if (cloud) {
          await cancelService({
            orgId: service.orgId,
            serviceId: service.id,
            history: updatedService.history ?? [],
            outletId: service.outletId,
            refundAmount: refund,
            refundWalletId: refund > 0 ? refundWalletId : null,
            keepParts: [...consumedParts],
            feeAmount: cancelFee,
            feeWalletId: cancelFee > 0 ? feeWalletId : null,
          });
        } else {
          const { restorations, updated: restoredParts } = computeStockRestore(service.spareparts, consumedParts);
          if (restorations.length) {
            const inventory = await repository.list('inventory');
            const toRestore = inventory
              .filter((item) => restorations.some((r) => r.itemId === item.id))
              .map((item) => {
                const r = restorations.find((x) => x.itemId === item.id)!;
                return { ...item, stock: item.stock + r.qty };
              });
            if (toRestore.length) await repository.putMany('inventory', toRestore);
          }

          // Refund a chosen amount: book it as an expense + debit the wallet. The
          // DP income stays (audit intact); the shop keeps any un-refunded balance.
          if (refund > 0 && refundWalletId) {
            const wallet = wallets.find((w) => w.id === refundWalletId);
            if (wallet) {
              await repository.put('expenses', {
                id: newId(),
                orgId: service.orgId,
                outletId: service.outletId,
                date: localDateStr(),
                category: 'Refund Servis',
                amount: refund,
                walletId: wallet.id,
                description: `Refund DP servis ${service.serviceNo}`,
                createdAt: now,
                updatedAt: now,
                deletedAt: null,
              });
              await repository.put('wallets', applyBalance(wallet, -refund));
            }
          }

          if (cancelFee > 0) {
            const wallet = wallets.find((w) => w.id === feeWalletId);
            if (wallet) {
              await repository.put('incomes', {
                id: newId(),
                orgId: service.orgId,
                outletId: service.outletId,
                date: localDateStr(),
                category: 'Servis',
                amount: cancelFee,
                walletId: wallet.id,
                description: `Biaya pengecekan servis ${service.serviceNo}`,
                serviceId: service.id,
                createdAt: now,
                updatedAt: now,
                deletedAt: null,
              });
              await repository.put('wallets', applyBalance(wallet, cancelFee));
            }
          }

          await repository.put('services', {
            ...updatedService,
            downPayment: service.downPayment + cancelFee,
            spareparts: restoredParts,
            updatedAt: now,
          });
        }
      }

      logActivity({
        action: 'service.status',
        entityType: 'service',
        entityId: service.id,
        entityLabel: service.serviceNo,
        meta: { from: service.status, to: express && paying ? 'lunas' : target, ...(express && paying ? { express: true } : {}) },
      });
      toast.success(
        express && paying
          ? t(target === 'lunas' ? 'serviceStatus.paidPickedDone' : 'serviceStatus.expressDone')
          : interpolate(t('serviceStatus.statusDone'), { status: t(`statusLabel.${target}`) }),
      );
      onSaved();
      onClose();
      // Tawaran WhatsApp tahap yang baru dicapai (L-85); Teknisi tak melihat nomor, jadi tak ditawari.
      const offer = canSeeCustomerPhone(role)
        ? waOfferAfterStatus({ target, isExpress: !!service.isExpress, handedOver: express && paying })
        : null;
      if (offer) onOfferWa?.(offer);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('serviceStatus.updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  // ---- Sub-action: receive DP (real cash in) ----
  const applyDp = async () => {
    const amount = parseRpInput(dpAmount);
    if (amount <= 0) return toast.warning(t('serviceStatus.dpAmountRequired'));
    if (!dpWalletId) return toast.warning(t('serviceStatus.dpWalletRequired'));
    setBusy(true);
    const now = new Date().toISOString();
    try {
      // DP is a billing write (income + wallet). Cloud uses the atomic
      // record_down_payment RPC (member-allowed) since direct wallet/income
      // writes are manager-only under RLS 0028; local mirrors it directly.
      const incomeId = newId();
      // Demo memakai adapter di memori, jadi DP-nya dicatat lokal.
      if (isCloudMode()) {
        await recordDownPayment({
          orgId: service.orgId,
          serviceId: service.id,
          walletId: dpWalletId,
          amount,
          outletId: service.outletId,
        });
      } else {
        await repository.put('incomes', {
          id: incomeId,
          orgId: service.orgId,
          outletId: service.outletId,
          date: localDateStr(),
          category: 'Servis',
          amount,
          walletId: dpWalletId,
          description: dpIncomeDescription(service.serviceNo),
          serviceId: service.id,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        const wallet = wallets.find((w) => w.id === dpWalletId);
        if (wallet) await repository.put('wallets', applyBalance(wallet, amount));
        await repository.put('services', {
          ...service,
          downPayment: service.downPayment + amount,
          updatedAt: now,
        });
      }
      setLastExpenseWallet(dpWalletId);
      logActivity({
        action: 'income.create',
        entityType: 'income',
        entityId: incomeId,
        entityLabel: `DP ${service.serviceNo}`,
        meta: { amount, serviceId: service.id },
      });
      toast.success(t('serviceStatus.dpDone'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('serviceStatus.dpFailed'));
    } finally {
      setBusy(false);
    }
  };

  // ---- Sub-action: correct final cost after settlement (owner/admin) ----
  // Hanya selisihnya yang dibukukan, hari ini. Pelunasan lama tidak disentuh,
  // jadi pendapatan bulan lalu tidak pindah ke bulan ini (dulu dihapus & dibukukan ulang).
  const applyKoreksi = async () => {
    if (!correctAmount.trim()) return toast.warning(t('serviceStatus.finalRequired'));
    const newFinal = parseRpInput(correctAmount);
    const oldFinal = service.finalCost;
    const delta = newFinal - oldFinal;
    if (delta === 0) {
      onClose();
      return;
    }
    // Koreksi ke Rp 0 menggratiskan tiket yang sudah dibayar: alasan wajib (L-101), server (0123) ikut menolak.
    const toZero = correctsToZero({ oldFinal, newFinal, warrantyClaimOf: service.warrantyClaimOf });
    const zeroReason = toZero ? cleanZeroReason(correctReason) : '';
    if (toZero && !zeroReason) return toast.warning(t('serviceStatus.zeroReasonRequired'));
    const wallet = wallets.find((w) => w.id === correctWalletId);
    if (!wallet) return toast.warning(t('serviceStatus.walletRequired'));
    if (delta < 0 && wallet.balance < -delta) {
      return toast.warning(interpolate(t('serviceStatus.walletShort'), { wallet: wallet.name, amount: fmtRp(-delta) }));
    }
    setBusy(true);
    const now = new Date().toISOString();
    const history = [
      ...(service.history ?? []),
      {
        at: now,
        status: 'edit' as const,
        by: me?.id ?? '',
        byName: me?.name ?? '',
        note: `Koreksi biaya final: ${fmtRp(oldFinal)} → ${fmtRp(newFinal)}`,
        internal: true,
      },
      // Entri TERAKHIR membawa alasan, tempat server membacanya.
      ...(zeroReason
        ? [
            {
              at: now,
              status: 'edit' as const,
              by: me?.id ?? '',
              byName: me?.name ?? '',
              note: interpolate(t('serviceStatus.zeroHistoryNote'), { reason: zeroReason }),
              internal: true,
              reason: zeroReason,
            },
          ]
        : []),
    ];
    try {
      if (isCloudMode()) {
        await correctServiceCost({
          orgId: service.orgId,
          serviceId: service.id,
          finalCost: newFinal,
          walletId: wallet.id,
          history,
        });
      } else {
        const row = {
          id: newId(),
          orgId: service.orgId,
          outletId: service.outletId,
          date: localDateStr(),
          amount: Math.abs(delta),
          walletId: wallet.id,
          description: costCorrectionDescription(service.serviceNo),
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        if (delta > 0) await repository.put('incomes', { ...row, category: 'Servis', serviceId: service.id });
        else await repository.put('expenses', { ...row, category: 'Refund Servis' });
        await repository.put('wallets', applyBalance(wallet, delta));
        await repository.put('services', { ...service, finalCost: newFinal, updatedAt: now, history });
      }
      setLastExpenseWallet(wallet.id);
      logActivity({
        action: 'service.status',
        entityType: 'service',
        entityId: service.id,
        entityLabel: service.serviceNo,
        meta: { correctFinalCost: true, from: oldFinal, to: newFinal },
      });
      toast.success(
        delta > 0
          ? interpolate(t('serviceStatus.correctedIn'), { amount: fmtRp(delta), wallet: wallet.name })
          : interpolate(t('serviceStatus.correctedOut'), { amount: fmtRp(-delta), wallet: wallet.name }),
      );
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('serviceStatus.correctFailed'));
    } finally {
      setBusy(false);
    }
  };

  // Biaya Final berubah (ketik atau chip estimasi): satu pembayaran ikut; yang
  // sudah dipecah dibiarkan.
  const changeCost = (next: string) => {
    setFinalCost(next);
    if (paying && splits.length === 1) {
      const due = settlementAmount(parseRpInput(next), service.downPayment, discount);
      setSplits([{ ...splits[0], amount: due > 0 ? fmtRpInput(String(due)) : '' }]);
    }
  };

  // Batal itu final dan memindah uang + stok: tombolnya menyebut konsekuensinya
  // dan selalu lewat konfirmasi berisi ringkasan.
  const cancelling = mode === 'status' && target === 'batal';
  const cancelRefund = service.downPayment > 0 ? Math.min(parseRpInput(refundAmount), service.downPayment) : 0;
  const cancelFee = parseRpInput(feeAmount);
  const partNames = (keepUsed: boolean) =>
    heldParts
      .filter(({ index }) => consumedParts.has(index) === keepUsed)
      .map(({ part }) => `${part.name} ×${part.qty}`)
      .join(', ');
  const cancelSummary = [
    t('serviceStatus.confirmCancelFinal'),
    cancelFee > 0 &&
      interpolate(t('serviceStatus.confirmCancelFee'), {
        amount: fmtRp(cancelFee),
        wallet: wallets.find((w) => w.id === feeWalletId)?.name ?? EMPTY_VALUE,
      }),
    cancelRefund > 0
      ? t('serviceStatus.confirmCancelRefund')
          .replace('{amount}', fmtRp(cancelRefund))
          .replace('{wallet}', wallets.find((w) => w.id === refundWalletId)?.name ?? EMPTY_VALUE)
      : service.downPayment > 0
        ? t('serviceStatus.confirmCancelKeep').replace('{amount}', fmtRp(service.downPayment))
        : '',
    partNames(false) && t('serviceStatus.confirmCancelToStock').replace('{parts}', partNames(false)),
    partNames(true) && t('serviceStatus.confirmCancelUsed').replace('{parts}', partNames(true)),
  ]
    .filter(Boolean)
    .join(' ');
  const requestCancel = () => {
    if (!note.trim()) return toast.warning(interpolate(t('serviceStatus.noteRequired'), { status: t('statusLabel.batal') }));
    // DP 100 rb, biaya cek 50 rb = refund 50 rb (bukan keduanya); DP kurang dari biaya cek = refund 0 + biaya cek sisanya.
    if (cancelFee > 0 && cancelRefund > 0) return toast.warning(t('serviceStatus.feeAndRefund'));
    if (cancelFee > 0 && !feeWalletId) return toast.warning(t('serviceStatus.feeWalletRequired'));
    setConfirmCancel(true);
  };

  const apply =
    mode === 'dp' ? applyDp : mode === 'koreksi' ? applyKoreksi : cancelling ? requestCancel : () => applyStatus();
  const applyLabel =
    mode === 'dp'
      ? t('serviceStatus.saveDp')
      : mode === 'koreksi'
        ? t('serviceStatus.updateCost')
        : cancelling
          ? cancelFee > 0
            ? interpolate(t('serviceStatus.cancelFee'), { amount: fmtRp(cancelFee) })
            : cancelRefund > 0
              ? t('serviceStatus.cancelRefund').replace('{amount}', fmtRp(cancelRefund))
              : t('serviceStatus.cancelTicket')
          : paying
            ? express
              ? `${t(target === 'lunas' ? 'serviceStatus.handoverApply' : 'serviceStatus.expressApply')}${settleDue > 0 ? ` · ${fmtRp(settleDue)}` : ''}`
              : settleDue > 0
                ? t('serviceStatus.receive').replace('{amount}', fmtRp(settleDue))
                : t('serviceStatus.markPaid')
            : noWarrantyNow
              ? t('serviceStatus.applyNoWarranty')
              : t('serviceStatus.apply');
  const noActions = modes.length === 0;
  const estimate = service.estimateCost ?? 0;
  const workTargets = allowed.filter((s) => s !== 'batal');

  // Isi yang memang kosong: mata melihat tanda pisah, pembaca layar mendengar "kosong".
  const emptyValue = (
    <>
      <span aria-hidden="true">{EMPTY_VALUE}</span>
      <span className="sr-only">{t('common.emptyValue')}</span>
    </>
  );
  // Titik warna kanal status: nada yang sama dengan lencana tahap (STATUS_BADGE).
  const DOT: Record<StatusBadge, string> = {
    info: 'bg-info-foreground',
    highlight: 'bg-highlight',
    warning: 'bg-warning-foreground',
    success: 'bg-success-foreground',
    'destructive-soft': 'bg-destructive',
  };
  const label = 'text-xs font-medium text-muted-foreground';
  const hint = 'text-xs leading-relaxed text-muted-foreground';
  const box = 'grid gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/60';
  // Dua kolom (jumlah + wallet) selama jendela cukup lebar (container query).
  const pair = 'grid gap-3 @min-[26rem]/sm:grid-cols-2';
  const money = 'font-mono tabular-nums placeholder:font-sans';
  const fold = 'group rounded-xl ring-1 ring-border/60 [&_summary::-webkit-details-marker]:hidden';
  const foldSummary =
    'flex cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11';
  const channel = (s: ServiceStatus, checked: boolean, danger = false) =>
    cn(
      'flex min-h-10 items-center gap-2.5 rounded-xl bg-card px-3 text-left text-sm font-medium ring-1 ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
      checked && !danger && 'bg-accent ring-2 ring-primary',
      checked && danger && 'bg-destructive-soft text-destructive ring-2 ring-destructive',
      s === 'batal' && !checked && 'text-destructive',
    );

  return (
    <>
    <FormDialog
      open={open}
      onClose={onClose}
      title={interpolate(t('serviceStatus.title'), { no: service.serviceNo })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            variant={cancelling ? 'destructive' : 'default'}
            className="min-w-32"
            onClick={apply}
            disabled={busy || noActions}
          >
            {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {applyLabel}
          </Button>
        </>
      }
    >
      <div className="@container/sm grid gap-4">
        <div className="flex items-center gap-3">
          <span className={label}>{t('serviceStatus.current')}</span>
          <Badge variant={STATUS_BADGE[service.status]}>{t(`statusLabel.${service.status}`)}</Badge>
        </div>

        {modes.length > 1 && (
          <div className="flex gap-0.5 rounded-full bg-secondary p-0.5" role="group">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                className="min-h-9 flex-1 rounded-full px-3 text-[13px] font-medium text-secondary-foreground outline-none transition-colors hover:bg-card/60 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgb(6_32_54/0.08)] pointer-coarse:min-h-11"
                onClick={() => setMode(m)}
              >
                {t(MODE_LABELS[m])}
              </button>
            ))}
          </div>
        )}

        {service.spareparts.length > 0 && (
          <div className={box}>
            <span className={label}>{t('serviceStatus.partsAndCost')}</span>
            <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
              {service.spareparts.map((p, i) => (
                <li key={`${p.itemId ?? 'm'}-${i}`} className="flex items-baseline justify-between gap-3">
                  <span className="inline-flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere] [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
                    {p.kind === 'manual' && <Banknote aria-hidden />}
                    {p.name}
                    {p.kind === 'manual' ? '' : ` ×${p.qty}`}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {fmtRp(p.kind === 'manual' ? p.costPrice : p.sellPrice * p.qty)}
                  </span>
                </li>
              ))}
            </ul>
            <p className={hint}>{t('serviceStatus.partsHint')}</p>
          </div>
        )}

        {noActions && (
          <p className="rounded-xl bg-surface p-3.5 text-sm text-muted-foreground ring-1 ring-border/60">
            {t('serviceStatus.final')}
            {!canSetStatus(role, 'lunas') && t('serviceStatus.finalRole')}.
          </p>
        )}

        {/* ---- Status sub-action ---- */}
        {mode === 'status' && allowed.length > 0 && (
          <>
            {/* Status tujuan, satu ketukan. Batal dipisah di bawah garis: final dan
                memindah uang, tak boleh sejajar dengan langkah kerja biasa. */}
            <div className="grid gap-2" role="radiogroup" aria-label={t('serviceStatus.target')}>
              <span className={label}>{t('serviceStatus.target')}</span>
              {workTargets.length > 0 && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(11rem,100%),1fr))] gap-2">
                  {workTargets.map((s) => {
                    // Terkunci sampai estimasi Disetujui (F-03.3): tombol tetap tampil agar
                    // alasannya terbaca, tetapi ketukan menjelaskan syaratnya (F-03.7).
                    const lock = approvalOnMove(service, s) ? null : approvalBlocker(service, s);
                    return (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={target === s}
                      aria-disabled={lock ? true : undefined}
                      className={cn(channel(s, target === s), lock && 'opacity-60')}
                      onClick={() => (lock ? toast.warning(t(lock)) : onTargetChange(s))}
                    >
                      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[STATUS_BADGE[s]])} />
                      {t(`statusLabel.${s}`)}
                    </button>
                    );
                  })}
                </div>
              )}
              {allowed.includes('batal') && (
                <div className="mt-1 flex border-t border-dashed border-border pt-3">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={target === 'batal'}
                    className={channel('batal', target === 'batal', true)}
                    onClick={() => onTargetChange('batal')}
                  >
                    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[STATUS_BADGE.batal])} />
                    {t('statusLabel.batal')}
                  </button>
                </div>
              )}
            </div>
            {needsApproval && (
              <label className={cn('flex cursor-pointer items-start gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/60 pointer-coarse:min-h-11', approved && 'ring-2 ring-primary')}>
                <Checkbox
                  className="mt-0.5"
                  checked={approved}
                  onCheckedChange={(v) => setApproved(v === true)}
                />
                <span className="grid min-w-0 gap-0.5">
                  <strong className="text-sm font-semibold">
                    {interpolate(t('serviceStatus.approvalCheck'), { amount: fmtRp(service.estimateCost) })}
                  </strong>
                  <small className={hint}>
                    {interpolate(t('serviceStatus.approvalHint'), { name: me?.name || '-' })}
                  </small>
                </span>
              </label>
            )}
            {canRecordReject && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/60">
                <span className="grid min-w-0 gap-0.5">
                  <strong className="text-sm font-semibold">{t('serviceStatus.rejectOnly')}</strong>
                  <small className={hint}>{t('serviceStatus.rejectOnlyHint')}</small>
                </span>
                <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={busy} onClick={() => void recordRejection()}>
                  {t('serviceStatus.rejectOnlyAction')}
                </Button>
              </div>
            )}
            {needsCost && (
              <div className="grid gap-2">
                <Field label={t('serviceStatus.finalCost')}>
                  <TextInput
                    capitalize="none"
                    className={money}
                    value={finalCost}
                    onChange={(e) => changeCost(fmtRpInput(e.target.value))}
                    placeholder="0"
                    inputMode="numeric"
                  />
                </Field>
                {/* Estimasi saat intake tak perlu diingat lalu diketik ulang. Hanya
                    sebelum harga disepakati: setelah Konfirmasi, tombol ini bisa
                    menurunkan harga yang sudah disetujui pelanggan dengan satu ketukan. */}
                {estimate > 0 && service.finalCost <= 0 && parseRpInput(finalCost) !== estimate && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="justify-self-start"
                    onClick={() => changeCost(fmtRpInput(String(estimate)))}
                  >
                    {t('serviceStatus.useEstimate').replace('{amount}', fmtRp(estimate))}
                  </Button>
                )}
              </div>
            )}
            {needsHandling && (
              <Field label={t('serviceStatus.handling')}>
                <TextInput
                  value={handling}
                  onChange={(e) => setHandling(e.target.value)}
                  placeholder={t('serviceStatus.handlingPh')}
                />
              </Field>
            )}
            {canExpress && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/60">
                <span className="grid min-w-0 gap-0.5">
                  <strong className="text-sm font-semibold">{t('serviceStatus.expressQ')}</strong>
                  <small className={hint}>
                    {t(target === 'lunas' ? 'serviceStatus.expressSubPaid' : 'serviceStatus.expressSub')}
                  </small>
                </span>
                <Button
                  type="button"
                  variant={express ? 'default' : 'outline'}
                  size="sm"
                  className="shrink-0"
                  aria-pressed={express}
                  aria-label={t('serviceStatus.expressAria')}
                  onClick={() => {
                    if (!express && target === 'selesai') seedPayment(finalCost);
                    setExpress(!express);
                  }}
                >
                  {t(express ? 'serviceStatus.expressOn' : 'serviceStatus.expressOff')}
                </Button>
              </div>
            )}
            {paying && settleDue > 0 && (
              <div className={box}>
                <span className={label}>{t('serviceStatus.splitLabel')}</span>
                {splits.map((s, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                    <SelectBox
                      aria-label={interpolate(t('serviceStatus.splitWallet'), { n: String(i + 1) })}
                      value={s.walletId}
                      onValueChange={(v) => setSplitWallet(i, v)}
                      options={walletOptions}
                      placeholder={t('serviceStatus.walletPh')}
                    />
                    <TextInput
                      capitalize="none"
                      className={money}
                      aria-label={interpolate(t('serviceStatus.splitAmount'), { n: String(i + 1) })}
                      inputMode="numeric"
                      value={s.amount}
                      onChange={(e) => setSplitAmount(i, e.target.value)}
                      placeholder="0"
                    />
                    {splits.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                        onClick={() => removeSplit(i)}
                        title={t('serviceStatus.splitRemove')}
                        aria-label={t('serviceStatus.splitRemove')}
                      >
                        <X aria-hidden />
                      </Button>
                    ) : (
                      <span aria-hidden />
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Button type="button" variant="outline" size="sm" onClick={addSplit}>
                    <Plus aria-hidden /> {t('serviceStatus.splitAdd')}
                  </Button>
                  <span
                    className={cn(
                      'font-mono text-sm tabular-nums',
                      splitPaid === settleDue ? 'text-success-foreground' : 'text-warning-foreground',
                    )}
                    data-balanced={splitPaid === settleDue}
                  >
                    {fmtRp(splitPaid)} / {fmtRp(settleDue)}
                  </span>
                </div>
              </div>
            )}
            {needsWarranty && (
              <div className={box}>
                <span className={label}>{t('serviceStatus.warrantyLabel')}</span>
                <div className="grid gap-2">
                  <Field label={t('serviceStatus.warrantyService')}>
                    <TextInput
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className={money}
                      value={warrantyService}
                      onChange={(e) => setWarrantyService(e.target.value)}
                      placeholder="30"
                    />
                  </Field>
                  <WarrantyPresets
                    presets={warrantyPresets}
                    onPick={(d) => setWarrantyService(String(d))}
                    what={t('partWarranty.service')}
                  />
                </div>
                {service.spareparts.length > 0 && (
                  // Terisi dari garansi bawaan item/toko; jarang diubah, jadi dilipat.
                  <details className={cn(fold, 'bg-card')}>
                    <summary className={foldSummary}>
                      <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />
                      {t('serviceStatus.partWarranty')}
                      <span className="ml-auto text-xs font-normal text-muted-foreground">
                        {t('serviceStatus.partCount').replace('{n}', String(service.spareparts.length))}
                      </span>
                    </summary>
                    <div className="px-3.5 pb-3.5">
                      <PartWarrantyFields
                        parts={service.spareparts}
                        values={partDays}
                        onChange={(i, v) =>
                          setPartDays((prev) =>
                            service.spareparts.map((_, j) => (j === i ? v : prev[j] ?? '')),
                          )
                        }
                        presets={warrantyPresets}
                      />
                    </div>
                  </details>
                )}
                {noWarrantyNow && (
                  <Alert variant="warning">
                    <TriangleAlert aria-hidden />
                    <AlertDescription>{t('serviceStatus.noWarrantyMsg')}</AlertDescription>
                  </Alert>
                )}
              </div>
            )}
            {paying && lunasExcess > 0 && (
              <div className={box}>
                <span className={label}>
                  {interpolate(t('serviceStatus.excessLabel'), { amount: fmtRp(lunasExcess), dp: fmtRp(service.downPayment) })}
                </span>
                <div className={pair}>
                  <Field label={t('serviceStatus.refundToCustomer')}>
                    <TextInput
                      capitalize="none"
                      inputMode="numeric"
                      className={money}
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(fmtRpInput(e.target.value))}
                      placeholder="0"
                    />
                  </Field>
                  <Field label={t('serviceStatus.fromWallet')}>
                    <SelectBox
                      value={refundWalletId}
                      onValueChange={setRefundWalletId}
                      options={walletOptions}
                      placeholder={t('serviceStatus.pickWallet')}
                    />
                  </Field>
                </div>
                <p className={hint}>{t('serviceStatus.excessHint')}</p>
              </div>
            )}
            {target === 'batal' && service.downPayment > 0 && (
              <div className={box}>
                <span className={label}>
                  {interpolate(t('serviceStatus.refundDpLabel'), { amount: fmtRp(service.downPayment) })}
                </span>
                <div className={pair}>
                  <Field label={t('serviceStatus.refundAmount')}>
                    <TextInput
                      capitalize="none"
                      inputMode="numeric"
                      className={money}
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(fmtRpInput(e.target.value))}
                      placeholder="0"
                    />
                  </Field>
                  <Field label={t('serviceStatus.fromWallet')}>
                    <SelectBox
                      value={refundWalletId}
                      onValueChange={setRefundWalletId}
                      options={walletOptions}
                      placeholder={t('serviceStatus.pickWallet')}
                    />
                  </Field>
                </div>
                <p className={hint}>{t('serviceStatus.refundDpHint')}</p>
              </div>
            )}
            {target === 'batal' && (
              <div className={box}>
                <span className={label}>{t('serviceStatus.feeLabel')}</span>
                <div className={pair}>
                  <Field label={t('serviceStatus.feeAmount')}>
                    <TextInput
                      capitalize="none"
                      inputMode="numeric"
                      className={money}
                      value={feeAmount}
                      onChange={(e) => setFeeAmount(fmtRpInput(e.target.value))}
                      placeholder="0"
                    />
                  </Field>
                  <Field label={t('serviceStatus.feeWallet')}>
                    <SelectBox
                      value={feeWalletId}
                      onValueChange={setFeeWalletId}
                      options={walletOptions}
                      placeholder={t('serviceStatus.pickWallet')}
                    />
                  </Field>
                </div>
                <p className={hint}>
                  {t(service.downPayment > 0 ? 'serviceStatus.feeHintWithDp' : 'serviceStatus.feeHint')}
                </p>
              </div>
            )}
            {target === 'batal' && heldParts.length > 0 && (
              <div className={box}>
                <span className={label}>{t('serviceStatus.stockParts')}</span>
                <div className="grid gap-2">
                  {heldParts.map(({ part, index }) => {
                    const used = consumedParts.has(index);
                    return (
                      <div key={index} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                          {part.name} ×{part.qty}
                        </span>
                        <Button
                          type="button"
                          variant={used ? 'soft' : 'outline'}
                          size="sm"
                          className="shrink-0"
                          aria-pressed={used}
                          aria-label={interpolate(t(used ? 'serviceStatus.partUsedAria' : 'serviceStatus.partBackAria'), { name: part.name })}
                          onClick={() =>
                            setConsumedParts((prev) => {
                              const next = new Set(prev);
                              if (used) next.delete(index);
                              else next.add(index);
                              return next;
                            })
                          }
                        >
                          {t(used ? 'serviceStatus.partUsed' : 'serviceStatus.partBack')}
                        </Button>
                      </div>
                    );
                  })}
                </div>
                <p className={hint}>{t('serviceStatus.partFateHint')}</p>
              </div>
            )}
            <Field label={t(noteRequired ? 'serviceStatus.noteReq' : 'serviceStatus.noteOpt')}>
              <TextInput
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  target === 'batal'
                    ? t('serviceStatus.notePhCancel')
                    : target === 'selesai'
                      ? t('serviceStatus.notePhDone')
                      : t('serviceStatus.notePhWork')
                }
              />
            </Field>
            {service.downPayment > 0 && (
              <p className={hint}>
                {interpolate(t('serviceStatus.dpLine'), { amount: fmtRp(service.downPayment) })}{' '}
                {needsCost && lunasExcess > 0
                  ? interpolate(t('serviceStatus.excessLine'), { amount: fmtRp(lunasExcess) }) +
                    (paying ? '' : t('serviceStatus.excessLater'))
                  : interpolate(t('serviceStatus.remaining'), {
                      amount: fmtRp(outstandingBalance({ ...service, finalCost: parseRpInput(finalCost) || service.finalCost })),
                    })}
              </p>
            )}
          </>
        )}

        {/* ---- DP sub-action ---- */}
        {mode === 'dp' && (
          <>
            {staffDpOnly && (
              <p className="rounded-xl bg-surface p-3.5 text-sm text-muted-foreground ring-1 ring-border/60">
                {interpolate(t('serviceStatus.staffDpOnly'), { status: t(`statusLabel.${service.status}`).toLowerCase() })}
              </p>
            )}
            <Field label={t('serviceStatus.dpAmount')}>
              <TextInput
                capitalize="none"
                inputMode="numeric"
                className={money}
                value={dpAmount}
                onChange={(e) => setDpAmount(fmtRpInput(e.target.value))}
                placeholder="100.000"
              />
            </Field>
            <Field label={t('serviceStatus.toWallet')}>
              <SelectBox
                value={dpWalletId}
                onValueChange={setDpWalletId}
                options={walletOptions}
                placeholder={t('serviceStatus.pickWallet')}
              />
            </Field>
            <p className={hint}>
              {t('serviceStatus.dpHint')}
              {service.downPayment > 0 && interpolate(t('serviceStatus.dpSoFar'), { amount: fmtRp(service.downPayment) })}
            </p>
          </>
        )}

        {/* ---- Koreksi sub-action ---- */}
        {mode === 'koreksi' && (
          <>
            <Field label={t('serviceStatus.correctLabel')}>
              <TextInput
                capitalize="none"
                inputMode="numeric"
                className={money}
                value={correctAmount}
                onChange={(e) => setCorrectAmount(fmtRpInput(e.target.value))}
                placeholder="0"
              />
            </Field>
            {correctsToZero({
              oldFinal: service.finalCost,
              newFinal: correctAmount.trim() ? parseRpInput(correctAmount) : service.finalCost,
              warrantyClaimOf: service.warrantyClaimOf,
            }) && (
              <Field label={t('serviceStatus.zeroReason')}>
                <TextInput
                  value={correctReason}
                  maxLength={ZERO_REASON_MAX}
                  placeholder={t('serviceStatus.zeroReasonPh')}
                  onChange={(e) => setCorrectReason(e.target.value)}
                />
              </Field>
            )}
            <Field label={t(correctDelta < 0 ? 'serviceStatus.correctOutWallet' : 'serviceStatus.correctInWallet')}>
              <SelectBox
                value={correctWalletId}
                onValueChange={setCorrectWalletId}
                options={walletOptions}
                placeholder={t('serviceStatus.pickWallet')}
              />
            </Field>
            <p className={hint}>
              {correctDelta > 0
                ? interpolate(t('serviceStatus.correctInHint'), { amount: fmtRp(correctDelta) })
                : correctDelta < 0
                  ? interpolate(t('serviceStatus.correctOutHint'), { amount: fmtRp(-correctDelta) })
                  : interpolate(t('serviceStatus.correctNow'), { amount: fmtRp(service.finalCost) })}{' '}
              {t('serviceStatus.correctTail')}
            </p>
          </>
        )}

        {/* Riwayat lengkap ada di halaman detail; di sini hanya rujukan, dilipat. */}
        <details className={fold}>
          <summary className={foldSummary}>
            <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />
            {t('serviceStatus.history')}
            <span className="ml-auto font-mono text-xs font-normal text-muted-foreground">{history.length}</span>
          </summary>
          <ul className="m-0 grid list-none gap-3 px-3.5 pb-3.5 pt-1">
            {[...history].reverse().map((h, i) => (
              <li key={i} className="flex gap-2.5">
                <span
                  aria-hidden
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    h.status === 'edit' ? 'bg-muted-foreground/50' : DOT[STATUS_BADGE[h.status as ServiceStatus]],
                  )}
                />
                <div className="grid min-w-0 gap-0.5">
                  <strong className="text-sm font-semibold">{(() => {
                    const k = historyKindForStaff(h, history);
                    return k === 'pickup'
                      ? t('services.pickedUp')
                      : k === 'unpickup'
                        ? t('serviceDetail.unpicked')
                        : k === 'return'
                          ? t('services.returned')
                          : k === 'unreturn'
                            ? t('serviceDetail.unreturned')
                        : k === 'edit'
                          ? t('serviceDetail.historyEdited')
                          : t(`statusLabel.${k}`);
                  })()}</strong>
                  <small className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {fmtDate(localDateOf(h.at))} · {h.byName || emptyValue}
                    {h.note ? ` · ${h.note}` : ''}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </FormDialog>
    <ConfirmDialog
      open={confirmCancel}
      title={t('serviceStatus.confirmCancelTitle').replace('{no}', service.serviceNo)}
      message={cancelSummary}
      confirmLabel={t('serviceStatus.confirmCancelAction')}
      cancelLabel={t('common.back')}
      danger
      onCancel={() => setConfirmCancel(false)}
      onConfirm={() => {
        setConfirmCancel(false);
        void applyStatus();
      }}
    />
    <ZeroCostReasonDialog
      open={confirmZeroCost && paying}
      onCancel={() => setConfirmZeroCost(false)}
      onConfirm={(zeroReason) => {
        setConfirmZeroCost(false);
        void applyStatus({ zeroCostOk: true, zeroReason });
      }}
    />
    <ConfirmDialog
      open={confirmZeroCost && !paying}
      title={t('serviceStatus.zeroTitle')}
      message={t('serviceStatus.zeroMsg')}
      confirmLabel={t('serviceStatus.zeroOk')}
      onCancel={() => setConfirmZeroCost(false)}
      onConfirm={() => {
        setConfirmZeroCost(false);
        void applyStatus({ zeroCostOk: true });
      }}
    />
    </>
  );
}
