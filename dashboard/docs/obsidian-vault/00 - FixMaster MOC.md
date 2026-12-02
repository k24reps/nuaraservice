---
title: FixMaster — Map of Content
aliases: [FixMaster MOC, Home, Index]
tags: [moc, fixmaster, index]
created: 2026-06-04
---

# 🛠️ FixMaster — Map of Content

> [!warning] Salinan Nuara Dashboard (21 Nov 2026)
> Vault ini ikut tersalin bersama kode FixMaster ke `nuaraservice/dashboard/`. Isinya tetap
> menjelaskan **kode ini** (data layer, RLS, keputusan, pelajaran bug), tetapi merek, harga,
> landing, operator, dan infrastruktur FixMaster tidak berlaku lagi. Spesifikasi Nuara ada di
> `../docs/` repo induk (PRD, TRD, IPD). Alasan dan cakupan salinan: [[Decisions & Bug Fixes#Disalin menjadi Nuara Dashboard (21 Nov 2026)]].

> [!abstract] Apa ini
> Knowledge base terkurasi untuk **FixMaster** — aplikasi web manajemen **usaha reparasi gadget & elektronik** (HP, laptop, tablet, dan perangkat elektronik konsumen). Vault ini merangkum sistem desain, halaman-halaman bertanda, navigasi, serta keputusan teknis & perbaikan bug penting dari sesi pengembangan.

> [!important] Domain — baca sebelum mulai
> FixMaster = **reparasi GADGET / ELEKTRONIK**, BUKAN bengkel kendaraan (motor/mobil/otomotif). "Servis" = perbaikan perangkat elektronik. Detail & istilah baku di [[Domain & Scope]]. Jika ragu soal konteks bisnis, baca catatan itu lebih dulu — jangan berasumsi.

## 🧭 Mulai dari sini

- [[Domain & Scope]] — **APA itu FixMaster** (anti salah-konteks) — baca paling awal
- [[Conventions]] — penamaan, struktur folder, perintah build/test/lint
- [[Design System]] — identitas visual FixMaster ("Precision Electronics Bench"); di Nuara digantikan dens-ui + `nuara-theme.css` (L-69), warna dan komponen Nuara di `../../docs/DBD.md`
- [[Tech Stack]] — React 19 + Vite + TypeScript + Zustand + TanStack Query
- [[Data Layer]] — pola repository, koleksi, adapter IndexedDB/Supabase
- [[Self-Hosting]] — runbook self-host milik FixMaster (Nuara belum self-host; rencana setelah rilis, IPD)
- [[Iconography]] — sejarah ikon FixMaster (komponen `Icon` Phosphor dihapus di L-68; Nuara memakai `lucide-react`)

## 🎛️ Navigasi & Layout

- [[Sidebar - Live Diagnostic Rail]] — sidebar sebagai panel kendali bench yang hidup

## 📄 Halaman Bertanda (Signature Pages)

Tiap halaman punya metafora "alat" sendiri tapi berbagi satu bahasa visual. Lihat [[Signature Pages]] untuk ringkasan, atau langsung:

| Halaman | Konsep | Catatan |
|---|---|---|
| Kasir & Stok (dulu Kasir + Inventori) | Register Readout + kartu stok | [[Signature Pages#Kasir & Stok — Register Readout\|↗]] |
| Dashboard | Diagnostic Panel | [[Signature Pages#Dashboard — Diagnostic Panel\|↗]] |
| Pelanggan | Contact Registry | [[Signature Pages#Pelanggan — Contact Registry\|↗]] |
| Supplier | Vendor Ledger / Purchase Docket | [[Signature Pages#Supplier — Vendor Ledger\|↗]] |
| Keuangan | Cashbook Tape | [[Signature Pages#Keuangan — Cashbook Tape\|↗]] |
| Laporan | Analyzer Printout | [[Signature Pages#Laporan — Analyzer Printout\|↗]] |
| Tugas | Job Board / Work Order | [[Signature Pages#Tugas — Job Board\|↗]] |
| Absensi | Punch Clock | [[Signature Pages#Absensi — Punch Clock\|↗]] |
| Detail Servis | Repair Ticket | [[Signature Pages#Detail Servis — Repair Ticket\|↗]] |
| Kalkulator Biaya | Register Tape | [[Signature Pages#Kalkulator Biaya — Register Tape (10 Nov 2026)\|↗]] |
| Pengaturan → Tarif | Tarif kalkulator | [[Signature Pages#Pengaturan — Tarif (10 Nov 2026)\|↗]] |
| Pengaturan → Saldo | Unit Meter (harga per unit) | [[Signature Pages#Pengaturan — Saldo (Unit Meter, 14 Nov 2026)\|↗]] |

## 🧠 Keputusan & Pelajaran

- [[Decisions & Bug Fixes]] — keputusan desain + bug nyata yang ditemukan saat verifikasi
- [[Testing & Security]] — audit keamanan, lingkungan staging, rencana testing RLS/edge (memori persisten)

## 📅 Log Sesi

- [[2026-06-04]] — sidebar Live Diagnostic Rail, konsistensi tema, pembuatan vault ini

## 🏷️ Tag utama

#fixmaster #design-system #signature-page #bugfix #decision #frontend

---
> [!note] Sumber kebenaran
> Kode hidup ada di `dashboard/src/` (salinan FixMaster). Vault ini adalah lapisan *pengetahuan* di atasnya — kalau kode berubah signifikan, perbarui catatan yang relevan.
