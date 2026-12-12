/**
 * Pembuat SQL data lama (L-104): usulan yang disetujui Pemilik (CSV) menjadi satu skrip transaksi. Hanya mengisi
 * kolom yang masih kosong dan tidak pernah mengubah harga, modal, stok, saldo, biaya, atau DP (P51.4); sebelum
 * COMMIT ringkasan uang dan stok dibandingkan, dan beda sedikit pun membatalkan transaksi.
 */
import { aktif, UUID } from './backup.mjs';
import { petaEjaan } from './pemetaan.mjs';
import { ALASAN_LAMA, CATATAN_LAMA, perluAlasanRp0 } from './usulan.mjs';

export const BRAND_MAX = 60;
export const DAMAGE_TYPE_MAX = 80;
export const DAMAGE_TYPES_MAX = 12;
export const PART_TYPE_MAX = 60;
export const NAMA_PENYESUAI = 'Penyesuaian data lama';

const rapat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const KARAKTER_KONTROL = /[\u0000-\u001f\u007f]/;

/** Literal teks SQL. Karakter kontrol ditolak sebelum sampai ke sini (lihat `bersihkan`). */
export const lit = (teks) => `'${String(teks).replace(/'/g, "''")}'`;
const litJson = (nilai) => `${lit(JSON.stringify(nilai))}::jsonb`;

/** Rapikan satu isian CSV dan tolak karakter kontrol; kembalikan teks atau lempar galat. */
function bersihkan(nilai, konteks) {
  const teks = rapat(nilai);
  if (KARAKTER_KONTROL.test(teks)) throw new Error(`${konteks}: ada karakter kontrol.`);
  return teks;
}

/**
 * Ringkasan uang dan stok yang tidak boleh berubah. Dua pengecualian yang SENGAJA diubah skrip:
 * kunci partType di spareparts dan catatan alasan lama di history; keduanya dikeluarkan dari ringkasan.
 */
export function kueriRingkasan() {
  const catatan = lit(CATATAN_LAMA);
  return `select
    (select count(*) from services) as n_tiket,
    (select coalesce(sum(final_cost), 0) from services) as final_cost,
    (select coalesce(sum(down_payment), 0) from services) as down_payment,
    (select md5(coalesce(string_agg(concat_ws('|', id, status, device, complaint, coalesce(final_cost, 0), coalesce(down_payment, 0)), ',' order by id), '')) from services) as sidik_tiket,
    (select md5(coalesce(string_agg(coalesce((select string_agg((e - 'partType')::text, ',' order by o) from jsonb_array_elements(spareparts) with ordinality t(e, o)), ''), '|' order by id), '')) from services) as sidik_suku_cadang,
    (select count(*) from services s, jsonb_array_elements(coalesce(s.history, '[]'::jsonb)) h where h->>'note' is distinct from ${catatan}) as n_riwayat,
    (select count(*) from expenses) as n_pengeluaran,
    (select coalesce(sum(amount), 0) from expenses) as jumlah_pengeluaran,
    (select count(*) from incomes) as n_pemasukan,
    (select coalesce(sum(amount), 0) from incomes) as jumlah_pemasukan,
    (select count(*) from sales) as n_penjualan,
    (select coalesce(sum(total), 0) from sales) as jumlah_penjualan,
    (select coalesce(sum(balance), 0) from wallets) as saldo,
    (select count(*) from inventory_items) as n_barang,
    (select coalesce(sum(stock), 0) from inventory_items) as stok,
    (select coalesce(sum(min_stock), 0) from inventory_items) as stok_minimum,
    (select coalesce(sum(cost_price), 0) from inventory_items) as modal_barang,
    (select coalesce(sum(sell_price), 0) from inventory_items) as harga_barang`;
}

function pecahJenis(sel) {
  return rapat(sel)
    .split('|')
    .map((j) => j.trim())
    .filter(Boolean);
}

function periksaId(id, konteks) {
  if (!UUID.test(String(id ?? '').trim())) throw new Error(`${konteks}: id bukan UUID.`);
  return String(id).trim().toLowerCase();
}

/**
 * `data` = Backup atau hasil `bacaTabel` (objek berbentuk Backup); `csv` = `{ tiket, part, lunas }` berisi baris hasil `bacaCsv`.
 * Mengembalikan `{ sql, angka }`; melempar galat berisi SEMUA masalah sekaligus (satu per baris).
 */
export function bangunSql(data, csv, { sidikJari = 'tidak dicatat', waktuBuat = new Date().toISOString() } = {}) {
  const masalah = [];
  const catat = (pesan) => masalah.push(pesan);
  const label = data.labelSumber ?? 'Backup';
  const tiketBackup = new Map((data.collections.services ?? []).map((s) => [String(s.id).toLowerCase(), s]));

  const perTiket = new Map();
  const lihat = new Set();
  csv.tiket.forEach((baris, i) => {
    const konteks = `usulan-tiket.csv baris ${i + 2}`;
    try {
      const id = periksaId(baris.id, konteks);
      if (lihat.has(id)) throw new Error(`${konteks}: id ganda.`);
      lihat.add(id);
      const sumber = tiketBackup.get(id);
      if (!sumber) throw new Error(`${konteks}: tiket tidak ada di ${label} ini (CSV dan ${label} tidak sepasang?).`);
      const merek = bersihkan(baris.merek_disetujui, `${konteks} merek_disetujui`);
      if (merek.length > BRAND_MAX) throw new Error(`${konteks}: merek lebih dari ${BRAND_MAX} huruf.`);
      const jenis = [...new Set(pecahJenis(bersihkan(baris.jenis_disetujui, `${konteks} jenis_disetujui`)))];
      if (jenis.length > DAMAGE_TYPES_MAX) throw new Error(`${konteks}: jenis kerusakan lebih dari ${DAMAGE_TYPES_MAX}.`);
      if (jenis.some((j) => j.length > DAMAGE_TYPE_MAX)) throw new Error(`${konteks}: satu jenis kerusakan lebih dari ${DAMAGE_TYPE_MAX} huruf.`);
      if (merek || jenis.length > 0) perTiket.set(id, { merek, jenis });
    } catch (e) {
      catat(e.message);
    }
  });

  const perPart = [];
  csv.part.forEach((baris, i) => {
    const konteks = `usulan-pembelian-luar.csv baris ${i + 2}`;
    try {
      const id = periksaId(baris.id, konteks);
      const sumber = tiketBackup.get(id);
      if (!sumber) throw new Error(`${konteks}: tiket tidak ada di ${label} ini.`);
      const urutan = Number.parseInt(baris.urutan, 10);
      const garis = Array.isArray(sumber.spareparts) ? sumber.spareparts[urutan - 1] : undefined;
      if (!Number.isInteger(urutan) || urutan < 1 || !garis) throw new Error(`${konteks}: urutan baris part tidak ada di tiket.`);
      if (garis.kind !== 'manual' || rapat(garis.name) !== rapat(baris.nama_part)) {
        throw new Error(`${konteks}: baris part tidak cocok dengan ${label} (nama atau jenis baris berbeda).`);
      }
      const jenis = bersihkan(baris.jenis_disetujui, `${konteks} jenis_disetujui`);
      if (jenis.length > PART_TYPE_MAX) throw new Error(`${konteks}: jenis part lebih dari ${PART_TYPE_MAX} huruf.`);
      if (jenis) perPart.push({ id, urutan, nama: rapat(garis.name), jenis });
    } catch (e) {
      catat(e.message);
    }
  });

  const lunas = [];
  const lihatLunas = new Set();
  csv.lunas.forEach((baris, i) => {
    const konteks = `lunas-rp0.csv baris ${i + 2}`;
    try {
      const id = periksaId(baris.id, konteks);
      if (lihatLunas.has(id)) throw new Error(`${konteks}: id ganda.`);
      lihatLunas.add(id);
      const sumber = tiketBackup.get(id);
      if (!sumber) throw new Error(`${konteks}: tiket tidak ada di ${label} ini.`);
      if (!perluAlasanRp0(sumber)) throw new Error(`${konteks}: bukan tiket Lunas Rp 0 tanpa alasan di ${label} ini.`);
      lunas.push(id);
    } catch (e) {
      catat(e.message);
    }
  });

  if (masalah.length > 0) throw new Error(`${masalah.length} masalah di berkas CSV:\n- ${masalah.join('\n- ')}`);

  // Satu merek, satu ejaan: "asus" yang diketik Pemilik mengikuti "Asus" yang sudah dipakai (seperti form tiket).
  const tiketAktif = aktif(data.collections.services);
  const ejaanMerek = petaEjaan([...tiketAktif.map((s) => s.brand), ...[...perTiket.values()].map((t) => t.merek)]);
  const ejaanPart = petaEjaan([
    ...tiketAktif.flatMap((s) => (s.spareparts ?? []).filter((p) => p?.kind === 'manual').map((p) => p.partType)),
    ...aktif(data.collections.inventory).map((i) => i.category),
    ...perPart.map((p) => p.jenis),
  ]);
  for (const t of perTiket.values()) if (t.merek) t.merek = ejaanMerek.get(t.merek.toLowerCase()) ?? t.merek;
  for (const p of perPart) p.jenis = ejaanPart.get(p.jenis.toLowerCase()) ?? p.jenis;

  const ringkasan = kueriRingkasan();
  const baris = [];
  const urut = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  const idTiket = [...perTiket.keys()].sort(urut);
  for (const id of idTiket) {
    const { merek, jenis } = perTiket.get(id);
    const set = [];
    if (merek) set.push(`brand = case when btrim(brand) = '' then ${lit(merek)} else brand end`);
    if (jenis.length > 0) set.push(`damage_types = case when damage_types = '[]'::jsonb then ${litJson(jenis)} else damage_types end`);
    baris.push(`update services set ${set.join(', ')} where id = ${lit(id)};`);
  }

  const urutPart = [...perPart].sort((a, b) => urut(a.id, b.id) || a.urutan - b.urutan);
  for (const p of urutPart) {
    // Cocokkan baris menurut posisi DAN nama DAN kind: tiket yang disunting sejak Backup tidak tersentuh.
    const cocok = `ord = ${p.urutan} and e->>'kind' = 'manual' and e->>'name' = ${lit(p.nama)} and not (e ? 'partType')`;
    baris.push(
      `update services set spareparts = (select jsonb_agg(case when ${cocok} then e || ${litJson({ partType: p.jenis })} else e end order by ord) from jsonb_array_elements(spareparts) with ordinality t(e, ord)) where id = ${lit(p.id)} and exists (select 1 from jsonb_array_elements(spareparts) with ordinality t(e, ord) where ${cocok});`,
    );
  }

  const entri = litJson([
    { at: waktuBuat, status: 'edit', by: '', byName: NAMA_PENYESUAI, note: CATATAN_LAMA, internal: true, reason: ALASAN_LAMA },
  ]);
  for (const id of [...lunas].sort(urut)) {
    baris.push(
      `update services set history = coalesce(history, '[]'::jsonb) || ${entri} where id = ${lit(id)} and status::text = 'lunas' and coalesce(final_cost, 0) = 0 and warranty_claim_of is null and not exists (select 1 from jsonb_array_elements(coalesce(history, '[]'::jsonb)) h where lower(h->>'note') like 'biaya final rp 0:%');`,
    );
  }

  const angka = { merek: [...perTiket.values()].filter((t) => t.merek).length, jenis: [...perTiket.values()].filter((t) => t.jenis.length > 0).length, part: perPart.length, lunas: lunas.length };

  const sql = [
    '-- Penyesuaian data lama ke format baru (Nuara Dashboard, L-104)',
    `-- Dibuat ${waktuBuat} dari ${label} bertanggal ${data.exportedAt ?? 'tidak tercatat'}`,
    `-- SHA-256 ${label}: ${sidikJari}`,
    `-- Isi: ${angka.merek} merek, ${angka.jenis} daftar jenis kerusakan, ${angka.part} jenis part pembelian luar, ${angka.lunas} catatan alasan Rp 0`,
    '--',
    '-- JALANKAN di Supabase, SQL Editor, hanya sesudah: (1) Backup baru diunduh dan disimpan, (2) migrasi 0122 sampai 0124 terpasang.',
    '-- Hanya mengisi kolom yang MASIH KOSONG; aman dijalankan dua kali. TIDAK mengubah harga, modal, stok, stok minimum, saldo,',
    '-- biaya, DP, pemasukan, atau pengeluaran. Bila ada galat, seluruh transaksi dibatalkan dan tidak ada yang berubah.',
    '',
    'begin;',
    'set local standard_conforming_strings = on;',
    '',
    `create temp table _nuara_sebelum on commit drop as select to_jsonb(x) as j from (${ringkasan}) x;`,
    '',
    ...baris,
    '',
    'do $$',
    'declare sebelum jsonb; sesudah jsonb;',
    'begin',
    '  select j into sebelum from _nuara_sebelum;',
    `  select to_jsonb(x) into sesudah from (${ringkasan}) x;`,
    '  if sebelum is distinct from sesudah then',
    "    raise exception 'Penyesuaian dibatalkan: ringkasan uang atau stok berubah. Sebelum: %, sesudah: %', sebelum, sesudah;",
    '  end if;',
    '  raise notice \'Penyesuaian data lama selesai; ringkasan uang dan stok tidak berubah.\';',
    'end $$;',
    '',
    'commit;',
    '',
  ].join('\n');

  return { sql, angka };
}
