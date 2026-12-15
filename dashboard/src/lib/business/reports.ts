/**
 * Pure reporting aggregations for the Reports page. No DOM/repository deps →
 * fully unit-testable. Covers: income/expense trend series, profit by device
 * category, sparepart usage + restock, service funnel + turnaround, period
 * comparison, per-outlet comparison, and receivables aging.
 */
import type {
  Service,
  Income,
  Expense,
  InventoryItem,
  Outlet,
  Sale,
  ServiceStatus,
} from '@/data/types';
import {
  addDays,
  daysBetween,
  parseISODate,
  isInRange,
  localDateOf,
  localDateStr,
} from '@/lib/time';
import { normalizeBrand } from './deviceBrand';
import { needsCost } from './stock';
import {
  summarize,
  operatingIncomes,
  operatingExpenses,
  type FinanceSummary,
} from './finance';
import {
  cancelledProfit,
  heldCost,
  netCost,
  outstandingBalance,
  retainedDownPayment,
  PICKUP_NOTE,
  serviceProfit,
  sparepartCost,
} from './services';

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

// ---------- 1. Income vs expense trend series ----------
export interface TrendPoint {
  label: string;
  income: number;
  expense: number;
  net: number;
  /** Ember yang mulai setelah hari ini. Nolnya bukan fakta, jadi tidak digambar. */
  future?: boolean;
}

export interface TrendGeometry {
  width: number;
  height: number;
  pad: { top: number; right: number; bottom: number; left: number };
  plotW: number;
  plotH: number;
  /** Nilai tertinggi pada sumbu Y (minimal 1, supaya tidak pernah bagi nol). */
  max: number;
  /** Titik ke-i → koordinat X. */
  x: (i: number) => number;
  /** Nominal → koordinat Y. Sama untuk pemasukan dan pengeluaran (satu skala). */
  y: (value: number) => number;
  incPath: string;
  expPath: string;
  /** `incPath` yang ditutup ke garis dasar, untuk arsiran di bawah pemasukan. */
  incArea: string;
  gridYs: { y: number; value: number }[];
  /** Label sumbu X yang lolos penjarangan (maksimal ~8 supaya tidak berdesakan). */
  xLabels: { x: number; label: string }[];
  /** X titik terakhir yang sudah terjadi, bila ada ember di masa depan; selain itu null. */
  nowX: number | null;
}

const TREND_SIZE = { width: 720, height: 240 };
// Kiri 68: label Y terpanjang ("12,5 jt", 7–8 karakter mono 12px ≈ 58px) + 8
// jarak ke garis. Sejak viewBox selebar wadah (1:1), label tak lagi diskalakan,
// jadi 56 memotong "2,63 jt" di 390px.
const TREND_PAD = { top: 16, right: 16, bottom: 28, left: 68 };

/**
 * Geometri grafik tren: jalur, gridline, dan posisi label — murni, tanpa DOM.
 *
 * Dipakai `TrendChart` di layar DAN dokumen cetak laporan. Rumusnya hanya boleh
 * hidup sekali: dua salinan berarti grafik di PDF bisa diam-diam menggambar
 * bentuk yang berbeda dari yang dilihat pemilik di layar, dan tidak ada yang
 * akan menyadarinya.
 */
export function trendGeometry(
  points: TrendPoint[],
  size: { width?: number; height?: number } = {},
): TrendGeometry {
  const width = size.width ?? TREND_SIZE.width;
  const height = size.height ?? TREND_SIZE.height;
  const pad = TREND_PAD;
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...points.map((p) => Math.max(p.income, p.expense)));
  const n = points.length;

  const x = (i: number) => pad.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  // Garis berhenti di hari ini. Dulu sisa bulan digambar sebagai garis datar
  // nol, yang terbaca "tidak ada pemasukan" padahal harinya belum terjadi.
  const past = points.filter((p) => !p.future).length;
  const toPath = (sel: (p: TrendPoint) => number) =>
    points
      .slice(0, past)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(sel(p)).toFixed(1)}`)
      .join(' ');

  const incPath = toPath((p) => p.income);
  // Maksimal 8 label, dan tak lebih rapat dari satu per ±56 unit (label mono
  // "13/11" ±40px + jarak) — grafik selebar ponsel cuma muat 4.
  const maxLabels = Math.max(2, Math.min(8, Math.floor(plotW / 56)));
  const labelStep = Math.max(1, Math.ceil(n / maxLabels));

  return {
    width,
    height,
    pad,
    plotW,
    plotH,
    max,
    x,
    y,
    incPath,
    expPath: toPath((p) => p.expense),
    incArea: past === 0 ? '' : `${incPath} L ${x(past - 1)} ${pad.top + plotH} L ${x(0)} ${pad.top + plotH} Z`,
    gridYs: [0, 0.25, 0.5, 0.75, 1].map((f) => ({
      y: pad.top + plotH - f * plotH,
      value: Math.round(max * f),
    })),
    xLabels: points
      .map((p, i) => ({ x: x(i), label: p.label, i }))
      .filter(({ i }) => i % labelStep === 0),
    nowX: past < n && past > 0 ? x(past - 1) : past === 0 && n > 0 ? pad.left : null,
  };
}

type TrendMode = 'day' | 'week' | 'month';

/** Pick bucket granularity from the span so the chart never gets too dense. */
export function trendMode(from: string, to: string): TrendMode {
  const span = daysBetween(from, to);
  if (span <= 31) return 'day';
  if (span <= 184) return 'week';
  return 'month';
}

/**
 * Bucketed income/expense series across [from, to]. Daily for short ranges,
 * weekly for medium, monthly for long — keeps the line chart readable.
 */
export function trendSeries(
  incomes: Pick<Income, 'date' | 'amount' | 'category'>[],
  expenses: Pick<Expense, 'date' | 'amount' | 'category'>[],
  from: string,
  to: string,
  today: string = localDateStr(),
): TrendPoint[] {
  const mode = trendMode(from, to);
  const keys: string[] = [];
  const labels: string[] = [];
  const starts: string[] = [];
  const indexOf = new Map<string, number>();

  if (mode === 'month') {
    const start = parseISODate(from);
    const end = parseISODate(to);
    if (!start || !end) return [];
    let y = start.getFullYear();
    let m = start.getMonth();
    while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth())) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      indexOf.set(key, keys.length);
      keys.push(key);
      starts.push(`${key}-01`);
      labels.push(`${MONTH_LABELS[m]} ${String(y).slice(2)}`);
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
    }
  } else {
    const step = mode === 'week' ? 7 : 1;
    let cursor = from;
    while (cursor <= to) {
      const key = `b${keys.length}`;
      indexOf.set(key, keys.length);
      keys.push(key);
      starts.push(cursor);
      const d = parseISODate(cursor);
      labels.push(d ? `${d.getDate()}/${d.getMonth() + 1}` : cursor);
      cursor = addDays(cursor, step);
    }
  }

  const points: TrendPoint[] = labels.map((label, i) => ({
    label,
    income: 0,
    expense: 0,
    net: 0,
    future: starts[i] > today,
  }));
  const bucketIndex = (date: string): number => {
    if (mode === 'month') return indexOf.get(date.slice(0, 7)) ?? -1;
    const step = mode === 'week' ? 7 : 1;
    const offset = daysBetween(from, date);
    if (offset < 0) return -1;
    return Math.min(keys.length - 1, Math.floor(offset / step));
  };

  // Modal/prive pemilik tak masuk tren usaha — kalau ikut, grafiknya lebih
  // mencerminkan kapan pemilik menyuntik dana daripada kapan bengkel ramai.
  for (const i of operatingIncomes(incomes)) {
    if (!isInRange(i.date, from, to)) continue;
    const idx = bucketIndex(i.date);
    if (idx >= 0) points[idx].income += i.amount;
  }
  for (const e of operatingExpenses(expenses)) {
    if (!isInRange(e.date, from, to)) continue;
    const idx = bucketIndex(e.date);
    if (idx >= 0) points[idx].expense += e.amount;
  }
  for (const p of points) p.net = p.income - p.expense;
  return points;
}

// ---------- 2. Transaction rows (for the on-screen table + CSV) ----------
export interface TxnRow {
  date: string;
  type: 'Pemasukan' | 'Pengeluaran';
  category: string;
  description: string;
  amount: number; // signed: income positive, expense negative
}

/** Flatten incomes + expenses into signed rows, newest first. */
export function transactionRows(
  incomes: Pick<Income, 'date' | 'category' | 'description' | 'amount'>[],
  expenses: Pick<Expense, 'date' | 'category' | 'description' | 'amount'>[],
): TxnRow[] {
  const rows: TxnRow[] = [
    ...incomes.map((i) => ({
      date: i.date,
      type: 'Pemasukan' as const,
      category: i.category,
      description: i.description,
      amount: i.amount,
    })),
    ...expenses.map((e) => ({
      date: e.date,
      type: 'Pengeluaran' as const,
      category: e.category,
      description: e.description,
      amount: -e.amount,
    })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- 3. Profit by device category ----------
export interface CategoryProfit {
  category: string;
  count: number;
  revenue: number;
  profit: number;
}

/**
 * Revenue + gross profit grouped by device category, for realized services:
 * selesai/lunas yang sudah DIAMBIL (L-80, P18.27: unit yang belum diambil belum
 * masuk omzet). Profit = tagihan (biaya final − diskon) − modal.
 *
 * Tiket batal ikut bila ada uang yang tertinggal di toko: DP yang ditahan jadi
 * pendapatan, part terpakai & modal dadakan jadi biaya. Ia tidak menambah
 * `count`, karena unitnya tidak selesai. Cermin `category_profit` (0116).
 */
export function profitByDeviceCategory(services: Service[]): CategoryProfit[] {
  const map = new Map<string, CategoryProfit>();
  for (const l of realizedLines(services)) {
    const cur = map.get(l.category) ?? { category: l.category, count: 0, revenue: 0, profit: 0 };
    cur.count += l.units;
    cur.revenue += l.revenue;
    cur.profit += l.profit;
    map.set(l.category, cur);
  }
  return [...map.values()].sort((a, b) => b.profit - a.profit);
}

/** Satu tiket yang masuk laba Laporan: dasar bersama Laba per Kategori dan Laba per Merek. */
interface RealizedLine {
  category: string;
  /** Merek dengan spasi dirapatkan; '' = tanpa merek. */
  brand: string;
  /** 1 untuk unit yang diambil; 0 untuk tiket batal yang menahan DP atau modal. */
  units: 0 | 1;
  revenue: number;
  profit: number;
}

function realizedLines(services: Service[]): RealizedLine[] {
  const out: RealizedLine[] = [];
  for (const s of services) {
    const cancelled = s.status === 'batal';
    if (s.status !== 'selesai' && s.status !== 'lunas' && !cancelled) continue;
    if (!cancelled && !s.pickedUp) continue;
    const kept = cancelled ? retainedDownPayment(s) : null;
    if (cancelled && (kept === null || (kept === 0 && heldCost(s.spareparts) === 0))) continue;
    const category = s.category || 'Lainnya';
    const brand = normalizeBrand(s.brand ?? '');
    out.push(
      cancelled
        ? { category, brand, units: 0, revenue: kept ?? 0, profit: cancelledProfit(s) ?? 0 }
        : { category, brand, units: 1, revenue: netCost(s), profit: serviceProfit(s) },
    );
  }
  return out;
}

/** Urutan kode karakter: hasil yang sama di semua mesin, tak bergantung locale. */
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- 3b. Profit by brand ----------
export interface BrandProfit {
  /** '' = tanpa merek (tiket lama yang belum terisi); layar menamainya sendiri. */
  brand: string;
  count: number;
  revenue: number;
  profit: number;
}

/**
 * Omzet dan laba per merek (L-105, PRD F-12.7), dari himpunan tiket yang sama dengan
 * `profitByDeviceCategory`, jadi jumlah semua barisnya sama dengan jumlah kartu kategori.
 * "Asus", "ASUS", dan " asus " satu baris; ejaan yang tampil = yang paling sering dipakai,
 * sama banyak: urutan kode karakter. `category` menyaring satu jenis perangkat (null = semua).
 * Urut laba terbesar, laba sama menurut nama, tanpa merek selalu terakhir. Cermin `brand_profit` (0125).
 */
export function profitByBrand(services: Service[], category: string | null = null): BrandProfit[] {
  const groups = new Map<string, { spellings: Map<string, number>; count: number; revenue: number; profit: number }>();
  for (const l of realizedLines(services)) {
    if (category !== null && l.category !== category) continue;
    const key = l.brand.toLowerCase();
    const g = groups.get(key) ?? { spellings: new Map(), count: 0, revenue: 0, profit: 0 };
    if (l.brand) g.spellings.set(l.brand, (g.spellings.get(l.brand) ?? 0) + 1);
    g.count += l.units;
    g.revenue += l.revenue;
    g.profit += l.profit;
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({
      brand: [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || byCode(a[0], b[0]))[0]?.[0] ?? '',
      count: g.count,
      revenue: g.revenue,
      profit: g.profit,
    }))
    .sort((a, b) => Number(a.brand === '') - Number(b.brand === '') || b.profit - a.profit || byCode(a.brand, b.brand));
}

// ---------- 3c. Barang bermodal Rp 0 ----------
/**
 * `open` = barang stok yang modalnya sekarang masih Rp 0; `filled` = modalnya sudah diisi sesudah
 * baris lama tersimpan Rp 0; `external` = pembelian luar; `removed` = barang tak ada lagi di stok.
 */
export type ZeroCostKind = 'open' | 'filled' | 'external' | 'removed';

export interface ZeroCostItem {
  /** Id barang stok, atau `luar:<nama>` untuk pembelian luar. */
  key: string;
  name: string;
  tickets: number;
  sales: number;
  kind: ZeroCostKind;
}

export interface ZeroCostSummary {
  /** Tiket dan penjualan berbeda yang memuat paling sedikit satu baris bermodal Rp 0. */
  tickets: number;
  sales: number;
  items: ZeroCostItem[];
}

/**
 * Baris bermodal Rp 0 pada tiket Diambil dan penjualan periode itu (L-106, PRD F-12.8). Yang dibaca
 * modal yang tersimpan di baris, bukan modal barang sekarang: laba lama tidak berubah saat modal
 * barang diisi kemudian. Pemanggil mengoper tiket Diambil periode itu (himpunan Performa Teknisi);
 * penjualan batal dilewati di sini. Nama barang stok = nama sekarang di Kasir & Stok; sisanya ejaan
 * terkecil menurut urutan kode. Urut jumlah tiket + penjualan terbanyak, lalu nama.
 */
export function zeroCostItems(
  services: Service[],
  sales: Sale[],
  inventory: Pick<InventoryItem, 'id' | 'name' | 'costPrice'>[],
): ZeroCostSummary {
  const stock = new Map(inventory.map((i) => [i.id, i]));
  const groups = new Map<string, { name: string; itemId: string | null; tickets: Set<string>; sales: Set<string> }>();
  const ticketIds = new Set<string>();
  const saleIds = new Set<string>();
  const touch = (itemId: string | null, rawName: string, owner: Set<string>, ownerId: string, side: 'tickets' | 'sales') => {
    const name = rawName.trim().replace(/\s+/g, ' ');
    const key = itemId ? itemId : `luar:${name.toLowerCase()}`;
    const g = groups.get(key) ?? { name, itemId, tickets: new Set<string>(), sales: new Set<string>() };
    if (byCode(name, g.name) < 0) g.name = name;
    g[side].add(ownerId);
    owner.add(ownerId);
    groups.set(key, g);
  };
  for (const s of services) {
    for (const p of s.spareparts) {
      if (p.qty > 0 && p.costPrice <= 0) {
        touch(p.kind === 'manual' ? null : p.itemId, p.name, ticketIds, s.id, 'tickets');
      }
    }
  }
  for (const sale of sales) {
    if (sale.voided) continue;
    for (const l of sale.lines) {
      if (l.qty > 0 && l.costPrice <= 0) touch(l.itemId || null, l.name, saleIds, sale.id, 'sales');
    }
  }
  const items = [...groups.entries()].map(([key, g]): ZeroCostItem => {
    const item = g.itemId ? stock.get(g.itemId) : undefined;
    const kind: ZeroCostKind = !g.itemId
      ? 'external'
      : !item || item.costPrice === undefined
        ? 'removed'
        : needsCost(item)
          ? 'open'
          : 'filled';
    return { key, name: item?.name || g.name, tickets: g.tickets.size, sales: g.sales.size, kind };
  });
  items.sort((a, b) => b.tickets + b.sales - (a.tickets + a.sales) || byCode(a.name.toLowerCase(), b.name.toLowerCase()));
  return { tickets: ticketIds.size, sales: saleIds.size, items };
}

// ---------- 3d. Kerusakan terbanyak ----------
export interface DamageRow {
  type: string;
  /** Tiket masuk berjenis ini, Dibatalkan ikut. */
  tickets: number;
  /** Selesai atau Lunas: dasar `avgCost` dan `medianDays`. */
  finished: number;
  avgCost: number | null;
  medianDays: number | null;
}

export interface DamageSummary {
  /** Tiket masuk dalam cakupan (klaim garansi tidak), berjenis atau tidak. */
  total: number;
  /** Di antaranya yang jenis kerusakannya terisi. */
  filled: number;
  rows: DamageRow[];
}

/** Tiket masuk periode tanpa klaim garansi (unit yang sama kembali bukan kerusakan baru), menurut cakupan jenis perangkat. */
function damageScope(services: Service[], category: string | null): Service[] {
  return services.filter((s) => !s.warrantyClaimOf && (category === null || s.category === category));
}

/** Jenis perangkat tiket masuk periode dan jumlahnya, untuk chip kartu Kerusakan terbanyak. */
export function damageCategories(services: Service[]): [string, number][] {
  const count = new Map<string, number>();
  for (const s of damageScope(services, null)) count.set(s.category, (count.get(s.category) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || byCode(a[0], b[0]));
}

/**
 * Peringkat jenis kerusakan tiket yang MASUK periode (L-107, PRD F-12.9). Tiket berjenis dua dihitung
 * di keduanya, tiket tanpa jenis disebut lewat `filled`. Rata-rata biaya (setelah diskon, seperti omzet)
 * dan median hari hanya dari tiket Selesai/Lunas: tiket Dibatalkan atau yang masih dikerjakan belum punya
 * biaya final. Penulisan jenis digabung tanpa membedakan huruf besar kecil dan spasi tepi, ejaan terbanyak menang.
 */
export function damageRanking(services: Service[], category: string | null = null): DamageSummary {
  const scope = damageScope(services, category);
  type Group = { spellings: Map<string, number>; tickets: number; costs: number[]; days: number[] };
  const groups = new Map<string, Group>();
  let filled = 0;
  for (const s of scope) {
    const seen = new Set<string>();
    for (const raw of s.damageTypes ?? []) {
      const type = raw.trim();
      const key = type.toLowerCase();
      if (!type || seen.has(key)) continue;
      seen.add(key);
      const g: Group = groups.get(key) ?? { spellings: new Map(), tickets: 0, costs: [], days: [] };
      g.spellings.set(type, (g.spellings.get(type) ?? 0) + 1);
      g.tickets += 1;
      if (s.status === 'selesai' || s.status === 'lunas') {
        g.costs.push(netCost(s));
        const span = turnaroundDays(s);
        if (span !== null) g.days.push(span);
      }
      groups.set(key, g);
    }
    if (seen.size > 0) filled += 1;
  }
  const rows = [...groups.values()]
    .map((g): DamageRow => ({
      type: [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || byCode(a[0], b[0]))[0][0],
      tickets: g.tickets,
      finished: g.costs.length,
      avgCost: g.costs.length ? Math.round(g.costs.reduce((a, b) => a + b, 0) / g.costs.length) : null,
      medianDays: median(g.days),
    }))
    .sort((a, b) => b.tickets - a.tickets || byCode(a.type.toLowerCase(), b.type.toLowerCase()));
  return { total: scope.length, filled, rows };
}

// ---------- 4. Sparepart usage + restock ----------
export interface PartUsage {
  /** Part stok: nama barang. Pembelian luar (`outside`): jenis part, '' = belum digolongkan. */
  name: string;
  qty: number;
  cost: number;
  /** Pembelian luar (L-102): dihitung per jenis part, terpisah dari part stok. */
  outside?: boolean;
}

/** Kunci baris: part stok dan pembelian luar tak pernah bergabung walau namanya sama. */
export function partUsageKey(p: Pick<PartUsage, 'name' | 'outside'>): string {
  return p.outside ? `luar:${p.name}` : p.name;
}

/** Tulisan baris di layar dan kertas: "LCD · pembelian luar", "Belum digolongkan · pembelian luar". */
export function partUsageLabel(p: PartUsage, outsideLabel: string, unclassifiedLabel: string): string {
  return p.outside ? `${p.name || unclassifiedLabel} · ${outsideLabel}` : p.name;
}

/**
 * Sparepart yang benar-benar TERPAKAI: baris inventori yang stoknya sudah dipotong. Dulu setiap baris
 * dihitung — termasuk yang baru direncanakan — sehingga laporan pemakaian selalu lebih besar dari
 * kenyataan, dan dipakai untuk memutuskan pembelian.
 *
 * Pembelian luar (baris `manual`, bukan barang stok) ikut dihitung sejak L-102 (P45.5, P49): per JENIS
 * part sebagai baris terpisah bertanda `outside`, jadi "Beli LCD" dan "LCD" terhitung satu. Uangnya sudah
 * keluar saat dicatat, jadi baris di tiket Dibatalkan ikut (P49.4) dan `deducted` tak berlaku. Baris tanpa
 * jenis (lama) menjadi satu baris `outside` bernama ''.
 */
export function sparepartUsage(services: Service[]): PartUsage[] {
  const map = new Map<string, PartUsage>();
  const spellings = new Map<string, Map<string, number>>();
  for (const s of services) {
    for (const p of s.spareparts) {
      if (p.kind === 'manual') {
        const type = (p.partType ?? '').replace(/\s+/g, ' ').trim();
        const k = partUsageKey({ name: type.toLowerCase(), outside: true });
        const cur = map.get(k) ?? { name: type, qty: 0, cost: 0, outside: true };
        cur.qty += p.qty;
        cur.cost += p.qty * p.costPrice;
        map.set(k, cur);
        const votes = spellings.get(k) ?? new Map<string, number>();
        votes.set(type, (votes.get(type) ?? 0) + 1);
        spellings.set(k, votes);
        continue;
      }
      if (!p.deducted) continue;
      const key = p.name;
      const cur = map.get(key) ?? { name: key, qty: 0, cost: 0 };
      cur.qty += p.qty;
      cur.cost += p.qty * p.costPrice;
      map.set(key, cur);
    }
  }
  // Satu jenis, satu ejaan: yang paling sering dipakai menang ("LCD" mengalahkan "lcd").
  for (const [k, votes] of spellings) {
    const row = map.get(k);
    if (row) row.name = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  }
  return [...map.values()].sort((a, b) => b.qty - a.qty);
}

/** Items at or below their minimum stock threshold, neediest first. */
export function restockSuggestions(inventory: InventoryItem[]): InventoryItem[] {
  return inventory.filter((i) => i.stock <= i.minStock).sort((a, b) => a.stock - b.stock);
}

// ---------- 5. Tiket per tahap + turnaround ----------
/** Lima tahap yang dihitung Laporan (L-80, F-12.3), masing-masing menurut TANGGAL tahap itu. */
export type StageKey = 'masuk' | 'selesai' | 'diambil' | 'dibatalkan' | 'dikembalikan';

export const STAGE_ORDER: readonly StageKey[] = ['masuk', 'selesai', 'diambil', 'dibatalkan', 'dikembalikan'];

export const STAGE_LABELS: Record<StageKey, string> = {
  masuk: 'Masuk',
  selesai: 'Selesai',
  diambil: 'Diambil',
  dibatalkan: 'Dibatalkan',
  dikembalikan: 'Dikembalikan',
};

export type StageCounts = Record<StageKey, number>;

export const NO_STAGE_COUNTS: StageCounts = { masuk: 0, selesai: 0, diambil: 0, dibatalkan: 0, dikembalikan: 0 };

export interface FunnelStage {
  stage: StageKey;
  label: string;
  count: number;
}

/**
 * The LOCAL date a ticket was handed over ("Diambil", or "Dikembalikan" for a cancelled
 * ticket), else null. Prefers `pickedUpAt`; rows without it fall back to the latest pickup
 * entry in the history, then `updatedAt`. Mirror `category_profit` (0116).
 */
export function pickupDate(
  service: Pick<Service, 'pickedUp' | 'pickedUpAt' | 'updatedAt'> & Partial<Pick<Service, 'history'>>,
): string | null {
  if (!service.pickedUp) return null;
  const entry = [...(service.history ?? [])].reverse().find((h) => h.status === 'edit' && h.note === PICKUP_NOTE);
  const at = service.pickedUpAt ?? entry?.at ?? service.updatedAt;
  return at ? localDateOf(at) : null;
}

/**
 * Tickets per stage inside [from, to], each by the date of THAT stage, not by the ticket's
 * current status (P18.39): a ticket that came in 29 Oct and finished 3 Nov counts as Masuk in
 * October and Selesai in November. Local/demo mirror of the `service_stage_counts` RPC (0116).
 */
export function stageCounts(services: Service[], from: string, to: string): StageCounts {
  const c: StageCounts = { ...NO_STAGE_COUNTS };
  const within = (d: string | null) => d !== null && isInRange(d, from, to);
  for (const s of services) {
    if (within(localDateOf(s.createdAt))) c.masuk += 1;
    if (within(completionDate(s))) c.selesai += 1;
    const handed = pickupDate(s);
    if (s.status === 'batal') {
      if (within(cancelDate(s))) c.dibatalkan += 1;
      if (within(handed)) c.dikembalikan += 1;
    } else if (within(handed)) {
      c.diambil += 1;
    }
  }
  return c;
}

/** Counts as rows in workflow order; all five rows always present (a zero is a fact, not an omission). */
export function stageFunnel(counts: StageCounts): FunnelStage[] {
  return STAGE_ORDER.map((stage) => ({ stage, label: STAGE_LABELS[stage], count: counts[stage] }));
}

/**
 * The LOCAL date a service last reached "selesai" (L-83; dulu yang pertama), else null.
 *
 * Prefers the `completedAt` column (migrasi 0080). Memindai `history` adalah
 * jalur mundur untuk baris yang belum membawanya — adapter lokal/demo, dan
 * baris cloud lama seandainya backfill belum jalan. Karena kolom ini ada,
 * Laporan tidak lagi perlu memuat `history` sama sekali (≈78% tiap baris).
 */
export function completionDate(service: Service): string | null {
  if (service.completedAt) return localDateOf(service.completedAt);
  // Entri Selesai TERAKHIR, cermin 0118: tiket yang dimundurkan dari Selesai lalu diselesaikan ulang
  // tercatat pada penyelesaian terakhir.
  const entry = [...(service.history ?? [])].reverse().find((h) => h.status === 'selesai');
  return entry ? localDateOf(entry.at) : null;
}

/** Tanggal lokal tiket dibatalkan (entri `batal` terakhir), else null. */
export function cancelDate(service: Service): string | null {
  const entry = [...(service.history ?? [])].reverse().find((h) => h.status === 'batal');
  return entry ? localDateOf(entry.at) : null;
}

/**
 * Average turnaround in days (intake → first "selesai") across services that
 * have been completed. Returns 0 when none qualify.
 */
export function avgTurnaroundDays(services: Service[]): number {
  const spans: number[] = [];
  for (const s of services) {
    const done = completionDate(s);
    if (!done) continue;
    const span = daysBetween(localDateOf(s.createdAt), done);
    if (span >= 0) spans.push(span);
  }
  if (spans.length === 0) return 0;
  return spans.reduce((a, b) => a + b, 0) / spans.length;
}

// ---------- 6. Period comparison ----------
export interface PeriodComparison {
  current: FinanceSummary;
  previous: FinanceSummary;
  /** Pecahan, mis. 0.25 = +25%. `null` = tidak ada dasar pembanding. */
  incomeDelta: number | null;
  expenseDelta: number | null;
  netDelta: number | null;
}

/**
 * Jendela pembanding: periode sepanjang yang sama, berakhir sehari sebelum
 * `from`. Diekspor supaya pemanggil bisa MENGAMBIL data periode itu — dulu
 * batas ini hanya hidup di dalam periodComparison, sehingga tidak ada yang
 * sadar bahwa datanya tidak pernah ikut di-fetch.
 */
export function previousWindow(from: string, to: string): [string, string] {
  const span = daysBetween(from, to);
  return [addDays(from, -(span + 1)), addDays(from, -1)];
}

/**
 * Delta rasio terhadap periode sebelumnya; +1 = dua kali lipat, -1 = jadi nol.
 *
 * `null` berarti TIDAK ADA DASAR PEMBANDING — periode lalu nol sementara
 * periode ini tidak. Dulu kasus ini mengembalikan `1`, yang tampil sebagai
 * "+100,0%" dan tidak bisa dibedakan dari pertumbuhan dua kali lipat yang
 * sungguhan. Angka yang mengaku tidak punya dasar lebih berharga daripada
 * angka yang mengarangnya (PRODUCT.md, Prinsip 4).
 */
export function ratioDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

export interface ComparisonWindows {
  /** Jendela periode ini yang SUDAH terjadi: `to` dipotong ke hari ini. */
  current: [string, string];
  previous: [string, string];
  /** `to` dipotong karena periode masih berjalan. */
  clamped: boolean;
}

/**
 * Jendela yang adil untuk "vs periode lalu".
 *
 * Periode bawaan Laporan adalah bulan berjalan sampai tanggal terakhirnya. Dulu
 * 1–30 Nov dibandingkan dengan 30 hari penuh sebelumnya, padahal pada 14 Nov
 * baru ada 14 hari data — di pertengahan bulan selisihnya hampir selalu
 * "lebih buruk ±50%". Sekarang periode dipotong ke hari ini, dan satu bulan
 * kalender dibandingkan dengan rentang tanggal yang sama di bulan sebelumnya
 * (1–14 Nov vs 1–14 Okt), bukan 14 hari terakhir Oktober: sewa dan gaji jatuh
 * di tanggal yang sama tiap bulan, jadi jendela geser akan membandingkan bulan
 * yang membayar sewa dengan yang tidak.
 */
export function comparisonWindows(from: string, to: string, today: string = localDateStr()): ComparisonWindows {
  const clamped = from <= today && today < to;
  const end = clamped ? today : to;
  const f = parseISODate(from);
  const t = parseISODate(to);
  const wholeMonth =
    !!f &&
    !!t &&
    f.getDate() === 1 &&
    f.getFullYear() === t.getFullYear() &&
    f.getMonth() === t.getMonth() &&
    addDays(to, 1).slice(8) === '01';
  if (wholeMonth && f) {
    const prevFirst = localDateStr(new Date(f.getFullYear(), f.getMonth() - 1, 1, 12));
    const prevLast = addDays(from, -1);
    const prevEnd = addDays(prevFirst, daysBetween(from, end));
    return { current: [from, end], previous: [prevFirst, prevEnd < prevLast ? prevEnd : prevLast], clamped };
  }
  return { current: [from, end], previous: previousWindow(from, end), clamped };
}

/**
 * Compare the selected window against a previous window — by default the
 * immediately-preceding window of the same length (ending the day before
 * `from`); pass `prev` from `comparisonWindows` for the calendar-aware one.
 */
export function periodComparison(
  incomes: Pick<Income, 'date' | 'amount' | 'category'>[],
  expenses: Pick<Expense, 'date' | 'amount' | 'category'>[],
  from: string,
  to: string,
  prev: [string, string] = previousWindow(from, to),
): PeriodComparison {
  const [prevFrom, prevTo] = prev;
  const curInc = incomes.filter((i) => isInRange(i.date, from, to));
  const curExp = expenses.filter((e) => isInRange(e.date, from, to));
  const prevInc = incomes.filter((i) => isInRange(i.date, prevFrom, prevTo));
  const prevExp = expenses.filter((e) => isInRange(e.date, prevFrom, prevTo));
  const current = summarize(curInc, curExp);
  const previous = summarize(prevInc, prevExp);
  return {
    current,
    previous,
    incomeDelta: ratioDelta(current.income, previous.income),
    expenseDelta: ratioDelta(current.expense, previous.expense),
    netDelta: ratioDelta(current.net, previous.net),
  };
}

// ---------- 7. Per-outlet comparison ----------
export interface OutletStat {
  outletId: string | null;
  name: string;
  income: number;
  expense: number;
  net: number;
}

/**
 * Income/expense/net grouped by outlet over [from, to]. Transactions with a
 * null outlet_id (shared/legacy) are grouped under "Tanpa Cabang".
 */
export function outletComparison(
  incomes: (Pick<Income, 'date' | 'amount' | 'category'> & { outletId: string | null })[],
  expenses: (Pick<Expense, 'date' | 'amount' | 'category'> & {
    outletId: string | null;
  })[],
  outlets: Pick<Outlet, 'id' | 'name'>[],
  from: string,
  to: string,
): OutletStat[] {
  const nameOf = (id: string | null) =>
    id ? (outlets.find((o) => o.id === id)?.name ?? 'Cabang') : 'Tanpa Cabang';
  const map = new Map<string, OutletStat>();
  const bucket = (id: string | null) => {
    const key = id ?? '__none__';
    let cur = map.get(key);
    if (!cur) {
      cur = { outletId: id, name: nameOf(id), income: 0, expense: 0, net: 0 };
      map.set(key, cur);
    }
    return cur;
  };
  for (const i of operatingIncomes(incomes)) {
    if (!isInRange(i.date, from, to)) continue;
    bucket(i.outletId).income += i.amount;
  }
  for (const e of operatingExpenses(expenses)) {
    if (!isInRange(e.date, from, to)) continue;
    bucket(e.outletId).expense += e.amount;
  }
  for (const stat of map.values()) stat.net = stat.income - stat.expense;
  return [...map.values()].sort((a, b) => b.net - a.net);
}

// ---------- 8. Receivables aging ----------
export type AgingBucket = '0-7' | '8-30' | '31+';

export interface Receivable {
  serviceId: string;
  serviceNo: string;
  customerName: string;
  outstanding: number;
  ageDays: number;
  bucket: AgingBucket;
}

function agingBucket(ageDays: number): AgingBucket {
  if (ageDays <= 7) return '0-7';
  if (ageDays <= 30) return '8-30';
  return '31+';
}

/** Satu piutang sebelum umurnya dihitung — bentuk yang sama dari server (0074) maupun dari daftar tiket lokal. */
export interface ReceivableRow {
  serviceId: string;
  serviceNo: string;
  customerName: string;
  outstanding: number;
  /** Tanggal lokal mulai dihitung umurnya: tanggal selesai, atau tanggal masuk. */
  since: string;
}

/**
 * Umur piutang dari baris yang sudah disaring. Satu aturan umur untuk dua
 * sumber: RPC service_receivables (cloud — SELURUH tiket, bukan hanya yang
 * dibuat pada periode yang sedang dilihat) dan daftar tiket lokal.
 */
export function agingFromRows(rows: ReceivableRow[], today: Date = new Date()): Receivable[] {
  const todayStr = localDateStr(today);
  return rows
    .map((r) => {
      const ageDays = Math.max(0, daysBetween(r.since, todayStr));
      return { ...r, ageDays, bucket: agingBucket(ageDays) };
    })
    .sort((a, b) => b.ageDays - a.ageDays);
}

/**
 * Services where work is done ("selesai") but a balance is still owed
 * (tagihan setelah diskon > DP). Aged from completion date (fallback intake).
 */
export function receivablesAging(
  services: Service[],
  today: Date = new Date(),
): Receivable[] {
  const rows: ReceivableRow[] = [];
  for (const s of services) {
    if (s.status !== 'selesai') continue;
    const outstanding = outstandingBalance(s);
    if (outstanding <= 0) continue;
    rows.push({
      serviceId: s.id,
      serviceNo: s.serviceNo,
      customerName: s.customerName,
      outstanding,
      since: completionDate(s) ?? localDateOf(s.createdAt),
    });
  }
  return agingFromRows(rows, today);
}

/** Re-export for callers that want the inventory cost of a service's parts. */
export { sparepartCost };

// ---------- 9. Mutu & kecepatan servis ----------
/** Biaya akhir yang melewati estimasi lebih dari ini dihitung "meleset". */
export const OVER_ESTIMATE_TOLERANCE = 0.1;

export interface ServiceQuality {
  /** Tiket masuk periode ini, tanpa tiket klaim garansi. */
  intake: number;
  /** Dari tiket masuk itu, yang berstatus batal. */
  cancelled: number;
  /** Tiket klaim garansi yang masuk periode ini (unit yang balik). */
  claims: number;
  /** Unit yang SELESAI periode ini, tanpa klaim (kerja ulang bukan pekerjaan baru). */
  done: number;
  /** Median hari dari unit diterima sampai selesai; null tanpa unit selesai. */
  medianDays: number | null;
  /** Unit selesai yang punya estimasi dan biaya akhir. */
  estimated: number;
  /** Dari `estimated`, yang biaya akhirnya > estimasi + 10%. */
  overEstimate: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function turnaroundDays(s: Service): number | null {
  const done = completionDate(s);
  if (!done) return null;
  const span = daysBetween(localDateOf(s.createdAt), done);
  return span >= 0 ? span : null;
}

/**
 * Mutu servis dari dua himpunan yang berbeda definisi periodenya, sengaja:
 * batal & klaim dihitung dari tiket yang MASUK (kapan pelanggan datang),
 * kecepatan & estimasi dari unit yang SELESAI (kapan pekerjaan tuntas) —
 * definisi yang sama dengan Laba per Kategori dan Performa Teknisi.
 *
 * Median, bukan rata-rata: satu unit yang menunggu part tiga minggu menarik
 * rata-rata jauh dari pengalaman pelanggan biasa.
 */
export function serviceQuality(intake: Service[], done: Service[]): ServiceQuality {
  const fresh = intake.filter((s) => !s.warrantyClaimOf);
  const finished = done.filter((s) => !s.warrantyClaimOf);
  const withEstimate = finished.filter((s) => s.estimateCost > 0 && s.finalCost > 0);
  return {
    intake: fresh.length,
    cancelled: fresh.filter((s) => s.status === 'batal').length,
    claims: intake.length - fresh.length,
    done: finished.length,
    medianDays: median(finished.map(turnaroundDays).filter((d): d is number => d !== null)),
    estimated: withEstimate.length,
    overEstimate: withEstimate.filter((s) => s.finalCost > s.estimateCost * (1 + OVER_ESTIMATE_TOLERANCE)).length,
  };
}

export interface TechProfit {
  /** technicianId, atau nama untuk tiket lama tanpa id. */
  key: string;
  name: string;
  units: number;
  revenue: number;
  profit: number;
  medianDays: number | null;
}

/**
 * Teknisi menurut LABA dari unit yang DIAMBIL periode ini (L-80, P18.39; pemanggil
 * memberi tiket yang diambil di periode itu, dan fungsi ini menolak yang belum
 * diambil). Dulu papan ini
 * diurutkan menurut nilai Lunas, sehingga teknisi yang memasang LCD mahal
 * menang atas teknisi yang cepat dan bermargin baik — omzet part bukan
 * kerjanya. Klaim garansi tidak dihitung, sama dengan papan lama.
 */
export function technicianProfit(done: Service[]): TechProfit[] {
  const map = new Map<string, TechProfit & { spans: number[] }>();
  for (const s of done) {
    if (!s.technicianName || s.warrantyClaimOf) continue;
    if (s.status !== 'selesai' && s.status !== 'lunas') continue;
    if (!s.pickedUp) continue;
    const key = s.technicianId ?? s.technicianName;
    const cur = map.get(key) ?? { key, name: s.technicianName, units: 0, revenue: 0, profit: 0, medianDays: null, spans: [] };
    cur.units += 1;
    cur.revenue += netCost(s);
    cur.profit += serviceProfit(s);
    const span = turnaroundDays(s);
    if (span !== null) cur.spans.push(span);
    map.set(key, cur);
  }
  return [...map.values()]
    .map(({ spans, ...t }) => ({ ...t, medianDays: median(spans) }))
    .sort((a, b) => b.profit - a.profit || b.units - a.units);
}

export interface PickupWait {
  serviceId: string;
  serviceNo: string;
  customerName: string;
  customerPhone: string;
  status: ServiceStatus;
  ageDays: number;
  bucket: AgingBucket;
}

/**
 * Unit yang sudah selesai (atau batal) tapi belum diambil, tertua dulu. Umur
 * dihitung dari tanggal selesai; tiket batal dari tanggal batal, lalu
 * `updatedAt` bila riwayatnya tidak dimuat (daftar cloud tanpa `history`).
 */
export function awaitingPickup(
  services: Pick<
    Service,
    'id' | 'serviceNo' | 'customerName' | 'customerPhone' | 'status' | 'pickedUp' | 'createdAt' | 'updatedAt' | 'completedAt' | 'history'
  >[],
  today: Date = new Date(),
): PickupWait[] {
  const todayStr = localDateStr(today);
  return services
    .filter((s) => !s.pickedUp && (s.status === 'selesai' || s.status === 'lunas' || s.status === 'batal'))
    .map((s) => {
      const since =
        (s.status === 'batal' ? cancelDate(s as Service) : completionDate(s as Service)) ?? localDateOf(s.updatedAt);
      const ageDays = Math.max(0, daysBetween(since, todayStr));
      return {
        serviceId: s.id,
        serviceNo: s.serviceNo,
        customerName: s.customerName,
        customerPhone: s.customerPhone,
        status: s.status,
        ageDays,
        bucket: agingBucket(ageDays),
      };
    })
    .sort((a, b) => b.ageDays - a.ageDays);
}

// ---------- 10. Penjualan kasir ----------
export interface ProductSales {
  /** itemId; nama terbaru menang bila barangnya berganti nama. */
  key: string;
  name: string;
  qty: number;
  /** Omzet setelah diskon struk dibagi proporsional ke tiap baris. */
  revenue: number;
  profit: number;
}

export interface SalesBreakdown {
  /** Struk sah (tidak dibatalkan) di periode. */
  count: number;
  revenue: number;
  cost: number;
  /** Potongan harga yang diberikan: subtotal − total. */
  discount: number;
  /** Jumlah harga jual sebelum diskon, dasar persen diskon. */
  subtotal: number;
  voidCount: number;
  voidValue: number;
  /** Diurutkan menurut laba. */
  products: ProductSales[];
}

/**
 * Penjualan Kasir per barang. Diskon struk dibagi ke barisnya sebanding harga
 * jual, supaya jumlah omzet per barang SAMA dengan total struk (angka yang
 * dipakai Laba Rugi) — tanpa itu barang di struk berdiskon terlihat lebih
 * untung daripada kenyataannya. Struk batal dihitung terpisah, bukan dibuang:
 * pembatalan yang sering adalah hal yang perlu dilihat pemilik.
 */
export function salesBreakdown(
  sales: Pick<Sale, 'date' | 'lines' | 'subtotal' | 'total' | 'voided'>[],
  from: string,
  to: string,
): SalesBreakdown {
  const out: SalesBreakdown = {
    count: 0,
    revenue: 0,
    cost: 0,
    discount: 0,
    subtotal: 0,
    voidCount: 0,
    voidValue: 0,
    products: [],
  };
  const map = new Map<string, ProductSales>();
  for (const s of sales) {
    if (!isInRange(s.date, from, to)) continue;
    if (s.voided) {
      out.voidCount += 1;
      out.voidValue += s.total;
      continue;
    }
    out.count += 1;
    out.revenue += s.total;
    out.subtotal += s.subtotal;
    out.discount += Math.max(0, s.subtotal - s.total);
    const ratio = s.subtotal > 0 ? s.total / s.subtotal : 0;
    for (const l of s.lines) {
      const cost = l.qty * l.costPrice;
      out.cost += cost;
      const revenue = l.qty * l.sellPrice * ratio;
      const cur = map.get(l.itemId) ?? { key: l.itemId, name: l.name, qty: 0, revenue: 0, profit: 0 };
      cur.name = l.name;
      cur.qty += l.qty;
      cur.revenue += revenue;
      cur.profit += revenue - cost;
      map.set(l.itemId, cur);
    }
  }
  out.products = [...map.values()].sort((a, b) => b.profit - a.profit || b.qty - a.qty);
  return out;
}

// ---------- 11. Pintasan periode ----------
export const PERIOD_PRESETS = ['today', '7d', 'month', 'lastMonth', 'year'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/**
 * Rentang tanggal untuk satu pintasan. Bulan dan tahun memakai rentang
 * kalender PENUH, sama dengan bawaan halaman: bagian yang belum terjadi sudah
 * ditangani `comparisonWindows` dan grafik, jadi pintasan tak perlu memotongnya.
 */
export function periodPreset(id: PeriodPreset, today: string = localDateStr()): [string, string] {
  const d = parseISODate(today);
  if (!d) return [today, today];
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = (yy: number, mm: number, dd: number) => localDateStr(new Date(yy, mm, dd, 12));
  switch (id) {
    case 'today':
      return [today, today];
    case '7d':
      return [addDays(today, -6), today];
    case 'month':
      return [day(y, m, 1), day(y, m + 1, 0)];
    case 'lastMonth':
      return [day(y, m - 1, 1), day(y, m, 0)];
    case 'year':
      return [day(y, 0, 1), day(y, 11, 31)];
  }
}

// ---------- 12. Pelanggan ----------
export interface CustomerSpend {
  id: string;
  name: string;
  /** Tiket masuk + struk kasir di periode. */
  visits: number;
  /** Biaya servis yang selesai + belanja kasir di periode. */
  spend: number;
}

export interface CustomerStats {
  /** Pelanggan bernama yang datang, mengambil servis, atau belanja di periode. */
  active: number;
  /** Dari `active`, yang datanya baru dibuat di periode ini. */
  fresh: number;
  returning: number;
  /** Struk kasir tanpa pelanggan (pembeli umum). */
  walkIn: number;
  spendTotal: number;
  top: CustomerSpend[];
}

/**
 * Pelanggan periode ini. "Baru" = data pelanggannya dibuat di periode ini
 * (`newIds`, diambil dari kolom createdAt), bukan "tiket pertamanya di
 * periode": riwayat tiket lama sering tak termuat, data pelanggan selalu.
 * Belanja dihitung dari biaya servis yang SELESAI + kasir, definisi yang
 * sama dengan Laba Rugi; kunjungan dari tiket MASUK + struk.
 */
export function customerStats(
  intake: Pick<Service, 'customerId' | 'customerName'>[],
  done: Pick<Service, 'customerId' | 'customerName' | 'finalCost' | 'discount' | 'warrantyClaimOf'>[],
  sales: Pick<Sale, 'date' | 'total' | 'voided' | 'customerId' | 'customerName'>[],
  newIds: ReadonlySet<string>,
  from: string,
  to: string,
  topN = 5,
): CustomerStats {
  const map = new Map<string, CustomerSpend>();
  const touch = (id: string, name: string) => {
    const cur = map.get(id) ?? { id, name, visits: 0, spend: 0 };
    if (name) cur.name = name;
    map.set(id, cur);
    return cur;
  };
  let walkIn = 0;
  for (const s of intake) if (s.customerId) touch(s.customerId, s.customerName).visits += 1;
  for (const s of done) if (s.customerId && !s.warrantyClaimOf) touch(s.customerId, s.customerName).spend += netCost(s);
  for (const s of sales) {
    if (s.voided || !isInRange(s.date, from, to)) continue;
    if (!s.customerId) {
      walkIn += 1;
      continue;
    }
    const cur = touch(s.customerId, s.customerName ?? '');
    cur.visits += 1;
    cur.spend += s.total;
  }
  const all = [...map.values()];
  const fresh = all.filter((c) => newIds.has(c.id)).length;
  return {
    active: all.length,
    fresh,
    returning: all.length - fresh,
    walkIn,
    spendTotal: all.reduce((sum, c) => sum + c.spend, 0),
    top: all
      .filter((c) => c.spend > 0)
      .sort((a, b) => b.spend - a.spend || b.visits - a.visits)
      .slice(0, topN),
  };
}

// ---------- 13. Nilai stok ----------
export interface IdleItem {
  id: string;
  name: string;
  stock: number;
  /** Modal tertahan: stok × HPP. */
  value: number;
}

export interface StockValue {
  /** Stok × HPP seluruh barang (keadaan sekarang). */
  cost: number;
  /** Stok × harga jual: nilai bila semua laku di harga katalog. */
  retail: number;
  items: number;
  /** Barang bersisa yang tak terjual dan tak terpakai di periode. */
  idleCount: number;
  idleValue: number;
  /** Modal tertahan terbesar dulu. */
  idle: IdleItem[];
}

/**
 * Modal di rak, dan bagian yang tidak bergerak. "Bergerak" = terjual di Kasir
 * atau terpasang di tiket servis pada periode yang dipilih, jadi pilihan
 * periode menentukan arti "tak bergerak" (sebulan vs setahun).
 */
export function stockValue(
  inventory: Pick<InventoryItem, 'id' | 'name' | 'stock' | 'costPrice' | 'sellPrice'>[],
  sales: Pick<Sale, 'date' | 'voided' | 'lines'>[],
  services: Pick<Service, 'spareparts'>[],
  from: string,
  to: string,
): StockValue {
  const moved = new Set<string>();
  for (const s of sales) {
    if (s.voided || !isInRange(s.date, from, to)) continue;
    for (const l of s.lines) moved.add(l.itemId);
  }
  for (const s of services) for (const p of s.spareparts) if (p.itemId) moved.add(p.itemId);
  let cost = 0;
  let retail = 0;
  const idle: IdleItem[] = [];
  for (const i of inventory) {
    const stock = Math.max(0, i.stock);
    cost += stock * i.costPrice;
    retail += stock * i.sellPrice;
    if (stock > 0 && !moved.has(i.id)) idle.push({ id: i.id, name: i.name, stock, value: stock * i.costPrice });
  }
  idle.sort((a, b) => b.value - a.value);
  return {
    cost,
    retail,
    items: inventory.length,
    idleCount: idle.length,
    idleValue: idle.reduce((sum, i) => sum + i.value, 0),
    idle,
  };
}

// ---------- 14. Target bulanan ----------
/**
 * Bagian bulan yang sudah lewat untuk sebuah periode satu bulan kalender:
 * 1 untuk bulan yang sudah tutup, 0 untuk bulan yang belum mulai, dan
 * tanggal/hari-dalam-bulan untuk bulan berjalan (sama dengan `monthPace`
 * Dashboard). `null` bila periodenya bukan tepat satu bulan kalender — target
 * bulanan tidak bisa dibandingkan dengan seminggu atau setahun.
 */
export function monthTargetPace(from: string, to: string, today: string = localDateStr()): number | null {
  const f = parseISODate(from);
  const t = parseISODate(to);
  if (!f || !t) return null;
  const whole =
    f.getDate() === 1 && f.getFullYear() === t.getFullYear() && f.getMonth() === t.getMonth() && addDays(to, 1).slice(8) === '01';
  if (!whole) return null;
  if (today > to) return 1;
  if (today < from) return 0;
  return (daysBetween(from, today) + 1) / (daysBetween(from, to) + 1);
}

