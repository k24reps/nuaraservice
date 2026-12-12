# AGENTS.md: Panduan untuk AI Agent (Nuara Dashboard)

> Aturan untuk agent AI yang bekerja di folder `dashboard/` repo `nuaraservice`.
> Berkas ini ikut git, jadi tetap berlaku walau akun atau mesin berganti.
> Aturan repo induk (`../CLAUDE.md`) juga berlaku; bila bertentangan, aturan induk menang.

---

## 1. Apa ini, dan dari mana asalnya

**Nuara Dashboard** = aplikasi web internal **Nuara Service**, satu workshop reparasi
laptop/PC, HP, dan elektronik rumah tangga di Cimahi. Dipakai Pemilik, Admin konter, dan
Teknisi. Pelanggan tidak punya akun; mereka hanya membuka link lacak per tiket.

> [!] BUKAN bengkel kendaraan. "Servis" = perbaikan perangkat elektronik.

Kode di folder ini adalah **salinan sekali-jalan dari FixMaster** (`k24reps/fixmaster`,
commit `0175e8d`, 21 Nov 2026). Tidak ada sinkronisasi otomatis dari FixMaster. Perbaikan
di sana boleh disalin manual bila cocok, tetapi folder ini berkembang sendiri. Perubahan FixMaster sesudah salinan yang belum ada di sini dicatat di IPD, bagian "Selisih FixMaster setelah salinan" (`U-xx`), dan tidak disalin tanpa keputusan Pemilik.

Yang sengaja dibuang saat menyalin (bagian SaaS FixMaster): landing page, harga dan saldo
unit, panel operator vendor, demo publik dan gerbang lead, halaman legal, hapus akun
permanen, skrip deploy dan self-host milik infrastruktur FixMaster. Fitur toko tetap utuh.
Migrasi `0105_nuara_single_shop.sql` mematikan pemotongan saldo unit, membatasi database ke
**satu toko**, dan menutup RPC lead demo.

## 2. Sumber kebenaran

| Pertanyaan | Baca |
|---|---|
| Fitur apa yang diminta Pemilik, istilah, peran | `../docs/PRD.md` |
| Rencana kerja dan langkah berikutnya | `../docs/IPD.md` |
| Stack, struktur, env, perintah | `../docs/TRD.md` |
| Layar dan teks pesan target | `../docs/AFD.md` |
| Warna, font, komponen (token Nuara) | `../docs/DBD.md` |
| Cara kode ini bekerja (data layer, RLS, keputusan lama) | `docs/obsidian-vault/` |

Selama aplikasi masih berperilaku seperti FixMaster, selisihnya dengan PRD dicatat sebagai
daftar selisih di IPD dan diputuskan Pemilik satu per satu. Jangan menyesuaikan perilaku ke
PRD diam-diam di luar langkah IPD yang aktif.

## 3. Aturan baca vault (hemat token tapi akurat)

Vault `docs/obsidian-vault/` adalah warisan FixMaster: isinya tentang **kode ini**, jadi
tetap relevan, tetapi bagian merek, harga, dan infrastruktur FixMaster tidak berlaku.

- Tugas non-trivial: baca `00 - FixMaster MOC.md` dan `Conventions.md`, lalu ikuti
  `[[wikilink]]` yang relevan saja (mis. Data Layer).
- Tugas trivial (typo, satu baris, jalankan perintah): lewati vault.
- Jangan memuat seluruh vault sekaligus.

## 4. Konvensi

- **Warna**: jangan hardcode hex. Kelas Tailwind bertema (`bg-card`, `text-muted-foreground`,
  `bg-highlight`, ...) yang dipetakan ke `--nu-*` di `src/styles/nuara-theme.css` (warna DBD).
  Jangan baca `--nu-*` langsung kecuali di CSS tema. Token tata letak (jarak `--space-*`, ukuran
  kerangka, `--app-vh`, `--z-*`) ada di `src/styles/layout-tokens.css`; `tokens.css` dan `global.css`
  FixMaster sudah dicabut (L-69).
- **UI baru dan halaman yang dipindah (Fase B)**: komponen dens-ui di `src/components/dens/`
  (dens-ui v0.2.0, MIT, model shadcn, lihat README di folder itu) di atas Tailwind v4.
  `cn()` dari `@/lib/utils`. Satu halaman dipindah utuh, lalu CSS Module lamanya dihapus.
  Sejak L-68 tak ada CSS Module tersisa di `src/`.
- **Tiga syarat halaman yang dipindah** (tanpa ini kelas Tailwind tidak terbentuk atau gaya
  lama merembes): (1) elemen akarnya diberi atribut `data-nu`; (2) foldernya ditambah ke daftar
  `@source` di `src/styles/app.css`, atau berkasnya saja bila folder itu masih memuat halaman
  FixMaster (seperti `features/services` selama L-48 s.d. L-60, `features/pos` selama L-50 s.d. L-61, `features/finance` selama L-52 s.d. L-63, `features/settings` selama L-55 s.d. L-67); (3) foto per piksel halaman lain + probe
  `audit-*` sama dengan sebelum langkah.
- **Pengganti komponen FixMaster** sudah ada di `src/components/dens/` dengan API yang sama
  (`SummaryStrip`, `FilterChips`, `TextInput`, `SelectBox`, `FormDialog`, `ConfirmDialog`,
  `EmptyState`, `Field`/`FormMessage`, `ViewToggle`; daftar di README folder itu). Panel samping
  memakai `Sheet` dens. Pakai itu sebelum membuat
  yang baru. Fokus awal jendela lewat `data-autofocus`, bukan `autoFocus` (lihat form-dialog.tsx).
  Komponen dens yang juga dipakai di dalam halaman/modal FixMaster: akarnya `data-nu bg-transparent`
  (tanpa `data-nu` reset dens tidak berlaku; `[data-nu]` sendiri memberi latar halaman).
  Sebaliknya, bila halaman yang dipindah masih merender komponen FixMaster inline (bukan lewat
  portal), pasang `data-nu` per bagian, bukan di akar: reset `[data-nu] *` mengubah komponen lama
  (Kasir L-50: tombol `PosHistory` mengecil).
- **Arsitektur CSS** (`src/styles/app.css`): layer `theme` < `base` (`base.css`: reset, tipografi
  dasar, fokus, bilah gulir, aturan target sentuh) < `nu-base` (reset dens-ui) < `utilities`. Tak
  ada CSS Module dan tak ada layer `legacy`. Semua aturan global HARUS di layer `base`: aturan tak
  berlayer mengalahkan utilitas (mis. `::selection` global menimpa `selection:bg-amber`).
  Preflight Tailwind sengaja TIDAK global (`dens-base.css`, terbatas ke `[data-slot]`/`[data-nu]`).
  Aturan `!important` di `base.css` yang mengenai elemen dens-ui harus mengecualikan lingkup itu
  (`:not(:where([data-slot], [data-nu], ...))`), seperti aturan target sentuh 44px: `!important`
  di layer lebih awal tidak bisa dikalahkan utilitas. Nama variabel tema Tailwind (`--text-sm`,
  `--radius-lg`, ...) ditulis langsung di `@theme inline`. Aturan yang harus menyentuh leluhur
  halaman (utilitas tak bisa menjangkaunya, mis. scroll-padding `<html>` Kalkulator) ditulis di
  `app.css` dengan kait atribut `data-*` di akar halaman (`html:has([data-calc-page])`), bukan
  nama kelas.
- **Breakpoint kerangka**: varian kustom `drawer:` (<=1024px), `narrow:` (<=768px), `phone:`
  (<=720px), `compact:` (<=640px), kuerinya sama persis dengan media query CSS lama. Jangan
  memakai `max-lg:` dan sejenisnya untuk breakpoint yang harus sejalan dengan halaman lama
  (Tailwind memakai `width < x`, bukan `max-width: x`).
- **Target sentuh**: kontrol dens-ui baru wajib `pointer-coarse:` ke 44px (tombol/isian/item menu:
  `pointer-coarse:min-h-11`; kontrol kecil: area `::after` 44px). Di perangkat bermouse 40px boleh.
- **Toast**: selalu lewat `toast.success/error/warning/info` dari `@/stores/toast` (sonner di
  baliknya), jangan impor sonner langsung.
- **Portal dan `#root`**: `#root` memakai `isolation: isolate`, jadi lapisan yang harus tampil di
  atas dialog atau laci (toast) dirender lewat portal ke `body`.
- Motif visual FixMaster ("Precision Electronics Bench", maskot VOLT, rail diagnostik) **tidak**
  dipakai untuk UI baru dan hilang dengan sendirinya saat halaman dipindah.
- **Teks UI baru**: lewat `useT()` + translation key, Bahasa Indonesia, kalimat netral tanpa
  sapaan (tanpa "kamu", "Anda", "-mu"). Halaman lacak pelanggan boleh menyapa "kamu"; teks untuk pelanggan
  (template WhatsApp, S&K, nota) menyapa "Anda". Dijaga `src/i18n/neutralText.test.ts` (L-82): pengecualiannya
  tertulis di tesnya, dan teks layar staf baru yang menyapa membuat tes gagal. Pesan galat dari server masih
  memuat "Anda" (lihat IPD, Catatan L-82).
- **Data**: baca via `useCollection('<koleksi>')`, mutasi via `repository` (`src/data/`).
- **Logika domain**: murni dan testable di `src/lib/business/`, dipanggil dari UI.
- **Ikon**: `lucide-react` di semua UI (komponen `Icon` Phosphor dihapus di L-68). Satu-satunya
  Phosphor yang tersisa: logo WhatsApp (`components/dens/whatsapp-icon.tsx`).
- **Hanya tema terang** (DBD P9.5, P14.1). Varian `dark:` di komponen dens-ui tidak pernah aktif.
- **Font**: Figtree untuk teks, JetBrains Mono (`font-mono tabular-nums`) untuk nomor tiket,
  Rupiah, dan ID.
- **Import alias**: `@/` ke `src/`.
- **Breakpoint yang menjaga dari overflow wajib `@container`, bukan `@media`** (zoom aplikasi
  dan sidebar mengubah ruang konten tanpa menggeser media query). Detail di vault,
  `Decisions & Bug Fixes.md`.
- **Uang integer rupiah; data uang dan stok tidak diedit atau dihapus, hanya dibatalkan.**
- **Data pribadi pelanggan** (nomor WA, password/pola unit) tidak boleh masuk log atau URL: juga bukan `meta` Log Aktivitas,
  bukan query string GET ke Supabase (cari nomor lewat RPC POST `service_ids_by_phone`), dan bukan data Sentry (`lib/report.ts`
  menyaringnya). Link lacak hanya berbentuk kode (`trackingUrl`, `lib/trackHost.ts`); tak ada alamat nomor urut (L-83).
- **Pesan galat dari server** tampil lewat `neutralServerMessage` (`lib/business/serverMessage.ts`), dipasang di semua galat RPC
  (`data/supabase-client.ts`) dan tulis tabel (`rethrowWrite`). Pesan server baru ditulis netral di migrasinya; pemeta hanya untuk
  pesan warisan FixMaster.
- **Uang di cloud hanya lewat RPC.** Saldo akun, pemasukan, dan pengeluaran tak bisa ditulis langsung (0118); ubah akun kas lewat
  `patch` (kolom yang diubah saja), jangan upsert baris penuh yang membawa saldo basi. Laba dan modal hanya untuk Pemilik di server.
- **Trigger INSERT tiket** yang membersihkan kolom dari klien harus melewati baris yang sudah ada (`exists (select 1 from services
  where id = new.id)`, upsert) dan RPC definer (`current_user <> 'authenticated'`, mis. pemulihan cadangan).

## 5. Verifikasi (default setelah perubahan)

Semua perintah dari folder `dashboard/`.

```bash
npm run build   # type-check + build
npm run test    # vitest unit, offline (jumlah terkini di vault Testing & Security.md)
npm run lint    # eslint
npm run test:integration  # RLS/RPC ke staging (butuh .env.test.local)
```

Migrasi yang menyentuh akses atau RLS dibuktikan di PostgreSQL 16 lokal (database produksi tidak dipakai untuk uji; tes integrasi hanya ke stack uji kosong, TRD 9):

```bash
bash scripts/simulasi/jalankan.sh 0106_teknisi_role_hardening.sql scripts/simulasi/uji-0106.sql
```

Skrip memasang tiruan Supabase, menjalankan semua migrasi sebelum target, mengisi satu toko berisi staf dan tiket lama (`satu-toko.sql`), menjalankan berkas uji (satu transaksi + ROLLBACK, akhir yang diharapkan `UJI nnnn LULUS`), lalu menerapkan target dua kali (idempoten). Keluar bukan 0 bila uji tak lulus atau penerapan gagal (L-83). Yang tidak teruji di sana: PostgREST (termasuk sematan tabel dan upsert `supabase-js`), GoTrue, realtime. Uji penting: rusak-kan migrasinya sebentar (di salinan, bukan berkas repo) dan pastikan ujinya gagal.

Setiap migrasi baru juga dijalankan di **keadaan akhir**, karena migrasi baru bisa merusak jaminan migrasi lama tanpa ketahuan uji per migrasi (contoh nyata: 0107 menolak upsert yang dijamin 0106, audit 2 Des 2026):

```bash
bash scripts/simulasi/jalankan-akhir.sh
```

Blok uji yang hanya berlaku saat migrasinya dipasang (pengisian data lama, atau perilaku yang sengaja diganti migrasi sesudahnya) dibungkus `-- [hanya-saat-migrasi] <alasan>` ... `-- [/hanya-saat-migrasi]`; jangan memakainya untuk menyembunyikan regresi. Helper uji yang membaca baris sebelum JWT dipasang (argumen fungsi dievaluasi lebih dulu) harus `security definer`, atau RLS menyembunyikan barisnya.

Alat penyesuaian data lama (L-104, `scripts/data-lama/`, panduan di README folder itu) punya uji alur penuh sendiri; ia memasang semua migrasi, menyisipkan tiket lama tiruan, menjalankan kedua alat lewat jalur Backup dan jalur ekspor tabel (`ekspor-baca.sql`, `--tabel`; hasilnya harus sama), menerapkan SQL-nya dua kali, dan membuktikan bahwa perubahan uang atau stok yang disisipkan dibatalkan penjaganya:

```bash
bash scripts/simulasi/jalankan-data-lama.sh
```

CSV, SQL, dan ekspor tabel hasil alat itu memuat teks keluhan pelanggan: jangan di-commit (sudah di `.gitignore`).

> [!warning] Tes integrasi membuat dan menghapus pengguna sungguhan
> `.env.test.local` harus menunjuk proyek Supabase **staging milik Nuara**. Jangan pernah
> memakai kredensial staging atau produksi FixMaster yang tercatat di vault.

> [!warning] `tests/` tidak ikut type-check
> `tsc -b` hanya mencakup `src`. Periksa berkas tes baru dengan tsconfig sementara:
> `extends` app, `include: ["tests","src"]`, `types: ["node","vite/client"]`.
> Taruh tsconfig sementara itu DI DALAM `dashboard/` (hapus sesudah dipakai) dan jalankan `npx tsc -p <berkas>`:
> `types` dicari relatif ke lokasi tsconfig, jadi berkas di `/tmp` berhenti dengan galat global `TS2688` yang
> mudah tersaring `grep` dan tampak seperti "tidak ada galat". Pastikan berkas tes ikut: `--listFilesOnly | grep tier3`.

Untuk perubahan UI: foto render asli via Playwright, jangan menebak. Di **dev server** ada empat
harness (tidak ada di build produksi): `/demo` = aplikasi berisi data contoh
(`src/dev/DevSandbox.tsx`, dipakai skrip `scripts/shoot-*.mjs` dan probe di bawah),
`/dev/komponen` = katalog komponen dens-ui (`src/dev/ComponentShowcase.tsx`),
`/dev/layar?layar=masuk|daftar|lupa|pin|reset|reset-form|wizard` = layar sebelum aplikasi
(`src/dev/AuthPreview.tsx`), yang di mode lokal tidak pernah tampil, dan
`/dev/lacak?no=FM-0001..FM-0008[&kode=X][&gagal=1][&terburuk=1][&rute=titik|alamat|tidak][&privasi=0][&mati=1][&kembali=1][&rahasia=1]`
= halaman lacak publik dengan data contoh (`src/dev/TrackingPreview.tsx`; mode nomor hanya hidup di pratinjau lokal ini, karena alamat
nomor urut `/track` dihapus dari aplikasi di L-83 dan di cloud halaman lacak selalu mode kode;
parameter L-77: titik workshop terisi/hanya alamat/kosong, tanpa teks privasi, link di luar masa aktif, tiket batal yang
dikembalikan, dan penanda RAHASIA di semua catatan riwayat untuk membuktikan catatan dan nama staf tak pernah tampil).
Di emulasi ponsel, ukur DOM **sebelum** `screenshot({ fullPage: true })`: sesudahnya media
`pointer: coarse` hilang sampai navigasi berikutnya dan target sentuh terbaca 40px.
Di container cloud, versi browser bawaan `@playwright/test` tidak terpasang: jalankan skrip
audit dengan `PW_CHROMIUM=/opt/pw-browsers/chromium`. Folder `scripts/shots/` di-gitignore;
buat dulu bila belum ada.

```bash
BASE_URL=http://localhost:5173 node scripts/audit-mobile.mjs   # 5 lebar ponsel x 14 halaman
BASE_URL=http://localhost:5173 node scripts/audit-zoom.mjs     # 11 lebar desktop x 14 halaman
BASE_URL=http://localhost:5173 node scripts/audit-contrast.mjs  # kontras DOM: /demo, wizard, /dev/komponen, /dev/layar
```

Kontras tema Nuara diuji `src/styles/nuaraTheme.test.ts` (ikut `npm run test`): tambahkan
pasangan baru di sana saat komponen memakai kombinasi warna baru.

Langkah Fase B juga wajib membuktikan halaman lain tidak berubah dengan **foto per piksel**:
foto halaman lama sebelum dan sesudah (sama viewport, tema, dan `reducedMotion`), bandingkan
dengan `compare -metric AE -fuzz 2%` (ImageMagick), dan ukur derau dengan dua foto sebelum.
Selisih yang tersisa harus bisa dijelaskan (jam, kursor berkedip). Bila "sebelum" diambil dari
`git worktree` dengan `node_modules` di-symlink, beri vite.config worktree `cacheDir` sendiri dan
`server.fs.allow` ke `node_modules` asli; tanpa itu React jadi ganda dan font gagal dimuat
(vault, Decisions L-58).

Laporan ditulis ke `scripts/shots/{zoom,mobile}-report.json`. Saring empat positif palsu
sebelum menyimpulkan: `caption._srOnly`, `span.fm-visually-hidden`, `.sr-only` (teks khusus
pembaca layar di halaman dens-ui), dan elemen `text.` di dalam SVG. **Ukur DOM rect, jangan
membaca screenshot terkompresi.**

## 6. Pemeliharaan dokumen (bagian dari "selesai")

Perubahan signifikan (fitur, entity/`types.ts`, alur, keputusan desain, bug fix penting)
dianggap selesai bila kode **dan** dokumennya ada di commit yang sama:

1. Langkah IPD dicentang di `../docs/IPD.md` hanya setelah lolos verifikasi.
2. Perubahan spesifikasi ditulis ke dokumen `../docs/` yang relevan.
3. Perubahan cara kerja kode ditulis ke catatan vault yang relevan (Data Layer, Decisions).
4. Jumlah tes hanya dicatat di vault `Testing & Security.md`, bertanggal.

Pengecualian trivial: typo, satu baris, jalankan perintah, pertanyaan cepat.

## 7. Efisiensi biaya dan pilihan model

Agent tidak bisa mengganti model sendiri; sarankan di awal tugas.
- Tugas mekanis (memindah halaman ke dens-ui mengikuti pola yang sudah ada, build/test/lint,
  update dokumen rutin): sarankan model murah.
- Tugas berat (keputusan arsitektur, debugging rumit, selisih PRD yang ambigu): sarankan model kuat.
- Hindari loop "lanjutkan" beruntun; untuk tugas panjang sarankan `/goal`.

## 8. Skill proyek (`.claude/skills/`)

| Skill | Wewenang |
|---|---|
| `impeccable` (v0.1.5) | Semua yang visual dan UX, termasuk teks di dalam UI |
| `antislop-code` | Kebersihan komentar kode |
| `antislop-copywriting` | Prosa di luar UI: dokumen, commit, laporan |

Biner mesin impeccable (`.claude/skills/impeccable/scripts/bin/`) di-gitignore dan diunduh
ulang oleh peluncurnya saat pertama dipakai.
