# AFD (App Flow Document) - Nuara Dashboard

> Versi: 0.12 | Diperbarui: 2026-12-18 | Merujuk: PRD.md (F-xx, peran)

> [!note] Sejak 2026-11-21 (wawancara P13)
> Layar S-xx di sini adalah target. Aplikasi sekarang memakai layar dan rute FixMaster (mis. `/services`, `/t/<kode>`); selisihnya dicatat di IPD "Daftar Selisih". Teks pesan baru tetap ditulis di sini lebih dulu.

> [!note] Keputusan selisih 2026-11-26 (P18)
> Bagian yang berubah mengikuti keputusan Pemilik atas 36 selisih ditandai (P18.n). Teks pesan untuk perilaku baru (persetujuan estimasi, Express, izin serah, absensi terlambat, dan lainnya) ditulis di sini saat langkah Fase C terkait (IPD L-70 s.d. L-82) dikerjakan, sebelum kodenya.

## 1. Peta Layar
<!-- Rute dashboard di host app.nuaraservice.my.id; S-07 di host lacak.nuaraservice.my.id. -->
| ID | Layar | Rute/URL | Akses | Fitur terkait |
|---|---|---|---|---|
| S-01 | Masuk | `/masuk` | Publik | F-08 |
| S-02 | Ganti password | `/ganti-password` | Pemilik, Admin, Teknisi | F-08 |
| S-03 | Beranda | `/beranda` | Pemilik, Admin, Teknisi (isi per peran) | F-13, F-10, F-09 |
| S-04 | Daftar tiket | `/tiket` | Pemilik, Admin, Teknisi | F-02, F-03, F-05, F-09 |
| S-05 | Buat tiket | `/tiket/baru` | Pemilik, Admin | F-01, F-15 |
| S-06 | Detail tiket | `/tiket/[id]` | Pemilik, Admin, Teknisi (aksi per peran) | F-01, F-02, F-03, F-05, F-06, F-07, F-09, F-15 |
| S-07 | Tracking pelanggan | `lacak.nuaraservice.my.id/[kode]` | Publik | F-04 |
| S-08 | Cetak tanda terima | `/cetak/tiket/[id]` | Pemilik, Admin | F-06 |
| S-09 | Cetak nota | `/cetak/nota/[id]` | Pemilik, Admin | F-07, F-17 |
| S-10 | Daftar pelanggan | `/pelanggan` | Pemilik, Admin | F-14 |
| S-11 | Detail pelanggan | `/pelanggan/[id]` | Pemilik, Admin | F-14 |
| S-12 | Stok | `/stok` | Pemilik, Admin | F-09 |
| S-13 | Detail sparepart | `/stok/[id]` | Pemilik, Admin | F-09 |
| S-14 | Jual barang | `/jual` | Pemilik, Admin | F-17 |
| S-15 | Kas | `/kas` | Pemilik, Admin | F-07, F-11 |
| S-16 | Absensi | `/absensi` | Pemilik, Admin, Teknisi | F-10 |
| S-17 | Laporan bulanan | `/laporan` | Pemilik | F-12 |
| S-18 | Staf | `/staf` | Pemilik | F-08 |
| S-19 | Pengaturan | `/pengaturan` | Pemilik | F-16 |
| S-20 | Notifikasi (tidak dibuat; diganti kartu "perlu tindakan" di Beranda, P18.22) | `/notifikasi` | Pemilik, Admin, Teknisi | F-02, F-03, F-07 |
| S-21 | Tidak ditemukan / tanpa akses | rute tak dikenal | Publik | - |

## 2. Navigasi Utama
Kerangka mengikuti L-47: sidebar di layar lebar, laci di tablet, tab bawah dan menu Lainnya di HP. Lonceng notifikasi tidak ditampilkan (P18.22) dan pemilih cabang disembunyikan (P18.21). Menu per peran (P18.19, P18.20, P18.24): Pemilik dan Admin = menu aplikasi sekarang (Beranda, Servis, Kalkulator Biaya, Kasir & Stok, Pelanggan, Supplier, Keuangan, Tugas, Absensi; Pemilik juga Laporan, Log Aktivitas, Pengaturan); Teknisi = Beranda, Tiket, Absensi, Tugas. Kamus Istilah (`/istilah`) tidak punya item menu; sejak L-85 (P32.3) ia dibuka dari ikon bantuan "Kamus istilah" di bilah atas, di semua halaman dan untuk semua peran (tanpa angka toko di dalamnya), di sebelah kiri menu akun.

```mermaid
flowchart TD
  S01["S-01 Masuk"] --> S02["S-02 Ganti password (jika wajib)"]
  S01 --> S03["S-03 Beranda"]
  S02 --> S03
  S03 --> S04["S-04 Daftar tiket"]
  S04 --> S05["S-05 Buat tiket"]
  S04 --> S06["S-06 Detail tiket"]
  S05 --> S06
  S06 --> S08["S-08 Cetak tanda terima"]
  S06 --> S09["S-09 Cetak nota"]
  S03 --> S10["S-10 Pelanggan"] --> S11["S-11 Detail pelanggan"]
  S03 --> S12["S-12 Stok"] --> S13["S-13 Detail sparepart"]
  S03 --> S14["S-14 Jual barang"] --> S09
  S03 --> S15["S-15 Kas"]
  S03 --> S16["S-16 Absensi"]
  S03 --> S17["S-17 Laporan"]
  S03 --> S18["S-18 Staf"]
  S03 --> S19["S-19 Pengaturan"]
  S03 --> S20["S-20 Notifikasi"] --> S06
  WA["Pesan WA pelanggan"] --> S07["S-07 Tracking"]
```

## 3. Alur per Fitur
Teks pesan persis yang tampil di layar hanya ditulis di bagian 3 sampai 5 dokumen ini; PRD dan dokumen lain merujuknya. Dashboard memakai kalimat netral tanpa sapaan; hanya S-07 yang menyapa "kamu".

### F-01 Terima unit + buat tiket
**Layar:** S-04, S-05, S-06
**Pemicu:** Admin menekan "Buat tiket" di S-04 atau S-03.
**Alur utama:**
1. Admin mengetik nama atau nomor WA di S-05; daftar saran "Pelanggan terdaftar, klik untuk pakai:" menampilkan pelanggan yang cocok, dan memilih salah satu mengisi nama dan nomor. Tanpa memilih saran, nomor yang sama dengan pelanggan lama tetap tertaut ke pelanggan itu saat tiket disimpan (satu nomor = satu pelanggan); nama yang diketik dipakai di tiket, sedangkan kartu pelanggan lama tidak diganti namanya (P33.3).
2. Admin memilih jenis perangkat; daftar keluhan template berganti sesuai jenis. Mengisi **Merek** (label "Merek" di semua jenis, juga yang tidak mewajibkannya, P46.7; contoh "Samsung"; di bawah kolom muncul merek dari tiket sebelumnya yang cocok dengan ketikan, ketuk untuk memakainya, urut dari yang paling sering dipakai di jenis itu) dan **Model** (contoh "Galaxy A52"; wajib), lalu **Jenis kerusakan** (kelompok pilihan di atas kolom Keluhan, petunjuk "Boleh pilih lebih dari satu"; mengetuk pilihan menandainya dan menambahkan teksnya ke Keluhan, mengetuk lagi melepas tanda dan menghapus teks itu bila belum diubah), keluhan, kelengkapan, kondisi fisik, password/pola (opsional), DP + akun kas (opsional), teknisi (opsional), dan jenis tiket lewat pemilih "Biasa" atau "Express" (bukan kotak centang, P18.15). Jenis tidak bisa diubah sesudah tiket dibuat (P20.2). Express: kolom estimasi biaya wajib ("Isi estimasi untuk tiket Express."; lama pengerjaan tidak dibuat di L-72) dan petunjuk di bawah pemilih: "Express: pelanggan menunggu. Persetujuan lisan dicatat otomatis dan tiket langsung ke Pengerjaan."
3. Admin menekan "Simpan tiket"; sistem membuat nomor NS-xxxxx, kode tracking, pembayaran DP, riwayat "Diterima" (Express: lanjut "Pengerjaan" dengan catatan riwayat internal "Persetujuan lisan pelanggan (Express)").
4. S-06 terbuka dengan notifikasi "Tiket NS-0012 dibuat." dan tombol "Kirim link tracking" (F-05).

**Alur alternatif / gagal:**
- Merek kosong pada jenis yang mewajibkannya (awal: Laptop/PC dan HP/Tablet; Pemilik mengubahnya di Pengaturan > Operasional, kartu "Merek wajib") -> pesan di bawah kolom Merek "Merek wajib diisi untuk jenis perangkat ini"; Model kosong -> "Model wajib diisi". Daftar, nota, pesan WA, dan pencarian tetap memakai satu tulisan gabungan "Samsung Galaxy A52" (tidak digandakan bila Model sudah diawali merek); detail tiket (S-06) menambah baris Merek dan Jenis kerusakan. Mengubah tiket lama yang belum punya merek: Model berisi tulisan perangkat lama utuh, Merek boleh dikosongkan, dan kewajiban merek hanya berlaku untuk tiket baru (L-99).
- Input tidak valid -> pesan di bawah kolom: nomor WA "Nomor WA harus nomor seluler Indonesia, misalnya 0812 3456 7890."; keluhan kosong "Pilih minimal satu keluhan atau isi keluhan lain." (L-75; layar menggulir ke kolom yang salah). Nomor diterima 08xx, 628xx, atau +628xx dengan spasi, titik, tanda hubung, dan kurung diabaikan, lalu disimpan seragam 628 + 8-11 digit. Keluhan wajib hanya untuk tiket baru; pilihan cepatnya mengikuti jenis perangkat yang dipilih. Pelanggan terdaftar yang nomornya tersimpan 08xx ikut diseragamkan menjadi 628xx saat tiket disimpan (P25.2).
- Koneksi putus -> "Belum tersimpan. Cek koneksi internet, lalu tekan Coba lagi."; isian tetap; tombol Simpan berubah menjadi "Coba lagi" dan memakai penanda form yang sama sehingga tidak terbentuk tiket ganda (server menolak penanda kembar, migrasi 0112). Bila percobaan sebelumnya ternyata sudah tersimpan (balasannya hilang), tiket yang ada dipakai dan pemberitahuannya "Tiket NS-0012 sudah tersimpan."
- Sesi habis -> ke S-01 dengan pesan "Sesi berakhir. Masuk lagi untuk melanjutkan.", lalu kembali ke S-05; isian (kecuali password/pola unit) dipulihkan dari draf di browser, dan draf dihapus setelah tiket tersimpan. Draf ditulis selagi mengetik, bertahan setelah halaman dimuat ulang, dan hilang sendiri sesudah 24 jam (P25.1); tombol "Kosongkan" juga menghapusnya dan memberi form berikutnya penanda baru.
- Mengubah data tiket di S-06 (Admin/Pemilik) dengan nomor WA milik pelanggan lain -> "Nomor WA sudah dipakai <nama>."

### F-02 Tahap + tugaskan teknisi
**Layar:** S-04, S-06, S-20
**Pemicu:** Teknisi/Admin/Pemilik menekan tombol tahap di S-06.
**Alur utama:**
1. S-06 hanya menampilkan tombol tahap berikutnya yang sah untuk peran itu (BSD bagian 4).
2. Pengguna menekan tahap (opsional menulis catatan internal); untuk Selesai, isi biaya final dan garansi jasa + sparepart (hari).
3. Sistem menyimpan riwayat, mengirim sinyal realtime, dan membuat notifikasi sesuai bagian 5.
4. Notifikasi "Status diubah ke <tahap>."; untuk empat tahap yang punya tawaran (Konfirmasi biaya, Selesai, Diambil, Batal; Tunggu part tidak lagi, L-108), Admin/Pemilik langsung melihat dialog WhatsApp dengan template tahap itu terpilih (F-05, L-85).

**Teks tambahan L-85 (permintaan Pemilik 2026-12-07, P32):**
- Tiket Dibatalkan (P32.7, L-86; menggantikan blok "Alasan batal" di detail yang dibuat di L-85): di daftar Servis S-04, tampilan daftar dan kartu, slot Penanganan tiket itu diganti baris berlabel "Alasan batal" berisi catatan batal apa adanya (termasuk "Part terpakai: ..." bila ada), paling banyak dua baris dengan teks penuh di tooltip. Berlaku selama kolom Penanganan menyala di pengaturan kolom. Tanpa alasan tertulis, slot memakai aturan Penanganan biasa (catatan perbaikan bila ada). Label selalu tampil penuh, juga saat toko hanya memakai satu jenis catatan. Detail S-06 tidak punya blok alasan batal; alasan tetap terbaca di kartu riwayat tahap. Alasan tidak dikirim ke S-07 (F-04.8).

```mermaid
flowchart TD
  D["Diterima"] --> G["Diagnosa"]
  D --> K["Konfirmasi biaya"]
  G --> K
  K -- "Disetujui" --> T["Tunggu part"]
  K -- "Disetujui" --> P["Pengerjaan"]
  D -- "Express" --> P
  T --> P
  P --> T
  P --> S["Selesai"]
  S -- "Sisa 0 atau alasan serah" --> A["Diambil"]
  D -- "Admin/Pemilik" --> X["Dibatalkan"]
  G --> X
  K -- "Ditolak lalu dibatalkan" --> X
  T --> X
  P --> X
  S --> X
  X -- "Unit diserahkan" --> R["Dikembalikan"]
```

**Alur alternatif / gagal:**
- Urutan tahap (L-72, P18.5, P18.16): Diterima -> Diagnosa (boleh dilewati) -> Konfirmasi biaya (wajib untuk tiket Biasa) -> Tunggu part (boleh dilewati) -> Pengerjaan -> Selesai. Tiket Express boleh dari Diterima atau Diagnosa langsung ke Pengerjaan. Selesai hanya dari Pengerjaan. Pesan penolakan (layar dan server): ke Pengerjaan atau Tunggu part tanpa persetujuan -> "Estimasi belum disetujui pelanggan. Tandai persetujuan dulu."; tiket Biasa melompati Konfirmasi biaya -> "Tiket biasa harus melewati Konfirmasi biaya dan disetujui dulu."; Selesai dari tahap lain -> "Selesai hanya bisa dari tahap Pengerjaan."; pesan "Status tiket sudah berubah di perangkat lain (sekarang <tahap>). Muat ulang halaman lalu coba lagi." tetap untuk tabrakan dua perangkat.
- Saklar "Bayar dan serahkan sekaligus" (Selesai sekaligus Lunas dan diambil) hanya tampil di tiket Express (P20.1); tiket Biasa melewati Selesai, Lunas, lalu Tandai diambil sebagai langkah terpisah. Pada tiket Selesai yang pelanggannya datang, "Serahkan unit" tetap ada untuk semua jenis tiket.
- Teknisi membuka tiket orang lain -> detail terbaca, tombol ubah tidak tampil; permintaan paksa ditolak "Tiket ini ditugaskan ke <nama teknisi>." (tiket tanpa teknisi: "Tiket ini belum ditugaskan ke teknisi."). Teks yang sama tampil sebagai catatan di S-06 menggantikan deretan tombol, dan di S-04 label tahap serta tombol aksi per baris tidak tampil (P18.3, dikerjakan L-71).
- Permintaan paksa Teknisi yang tak terjangkau dari layar ditolak server dengan pesan: "Hanya Admin atau Pemilik yang bisa membuat tiket", "Hanya Admin atau Pemilik yang bisa mengisi nomor WA pelanggan", "Hanya Admin atau Pemilik yang bisa menugaskan teknisi", "Hanya Admin atau Pemilik yang bisa mengubah data pelanggan" (L-71b).
- Teknisi pada tiket yang ditugaskan kepadanya menekan "Ubah" -> formulir terbatas: tanpa nama dan nomor WA pelanggan, tanpa pilihan teknisi, tanpa pilihan cabang; yang bisa diubah jenis, perangkat, IMEI, kondisi fisik, kelengkapan, kunci layar, keluhan, dan estimasi. Menugaskan teknisi hanya Admin atau Pemilik. Tanpa teks baru (L-71).
- Teknisi tidak melihat nomor WA pelanggan di S-04, S-06, nota, dan pesan: baris nomor dan tombol kirim WA tidak ada, dan pencarian dengan angka nomor tidak menemukan tiket (P18.3, dikerjakan L-71; penegakan di database L-71b).
- Selesai tanpa garansi -> "Isi garansi jasa dan garansi sparepart (hari). Isi 0 jika tanpa garansi." Bila semuanya 0, peringatan muncul di dalam dialog Selesai (L-108, P56.5; dulu popup kedua "Selesai tanpa garansi?"): "Garansi jasa dan semua sparepart bernilai 0 hari. Nota dan halaman lacak akan menulis “Tanpa garansi”." dan tombol simpannya "Simpan tanpa garansi" menggantikan "Terapkan" (pada pelunasan sekaligus, tombol pelunasan tetap dan peringatan tetap tampil).
- Mundur tahap (L-72b, P18.16, P21): hanya Admin dan Pemilik, hanya satu langkah, hanya dari Diagnosa, Konfirmasi biaya, Tunggu part, Pengerjaan, atau Selesai, dan hanya selama unit belum diambil. Tombol "Mundurkan tahap" ada di "Lainnya" S-06. Tahap sebelumnya = tahap terdekat sebelum tahap sekarang yang pernah dilalui tiket itu menurut riwayat (Diterima selalu ada). Dialog berjudul "Kembalikan ke <tahap sebelumnya>?" dengan isi "<nomor tiket> akan kembali dari <tahap sekarang> ke <tahap sebelumnya>.", kolom "Alasan (wajib)" (kosong ditolak: "Isi alasan memundurkan tahap."), dan tombol "Mundurkan". Bila mundur sampai Konfirmasi biaya atau sebelumnya pada tiket Biasa, dialog menambahkan "Keputusan estimasi dihapus. Pelanggan perlu menyetujui lagi sebelum Pengerjaan." dan keputusan beserta stempelnya dihapus (estimasi bisa diubah lagi); tiket Express tidak kehilangan persetujuan lisannya. Dari Selesai ditambahkan "Garansi yang ditetapkan saat Selesai dihapus dan ditetapkan ulang saat tiket Selesai lagi." Notifikasi: "Tiket dikembalikan ke <tahap>". Riwayat internal (tidak tampil di S-07): "Dimundurkan dari <tahap> ke <tahap>: <alasan>". Teknisi tidak punya tombol ini, termasuk "buka lagi" dari Selesai yang dulu ada (P21.3).
- Pesan server untuk permintaan paksa: "Hanya Admin atau Pemilik yang bisa memundurkan tahap.", "Tiket yang sudah diambil tidak bisa dimundurkan.", "Mundur hanya satu langkah, ke <tahap sebelumnya>.", "Isi alasan memundurkan tahap."
- Diambil, Dibatalkan, dan Dikembalikan -> konfirmasi "Tahap ini final dan tidak bisa dimundurkan. Lanjutkan?"
- Dibatalkan (Admin/Pemilik, dari Diterima sampai Selesai) -> isi alasan + biaya cek (boleh 0); jika dibayar melebihi biaya cek, S-06 menampilkan kelebihan bayar untuk dikembalikan (F-07.7).
- Dikembalikan (Admin/Pemilik, dari Dibatalkan): tombol "Tandai dikembalikan", tidak terkunci oleh sisa tagihan (P18.4).
- Dikembalikan, teks staf (L-73, P18.4, P22.1): bagi tiket Dibatalkan yang unitnya belum diserahkan, S-04 dan S-06 memakai nama Dikembalikan di semua tempat. Tombol "Tandai dikembalikan" (tiket Selesai atau Lunas tetap "Tandai Diambil" atau "Serahkan unit"); penanda di daftar dan detail "Belum dikembalikan", sesudahnya "Dikembalikan" (di detail diikuti tanggal); petunjuk di daftar "Klik untuk menandai sudah dikembalikan" dan "Klik untuk membatalkan tanda dikembalikan"; notifikasi "Ditandai sudah dikembalikan", "Tanda dikembalikan dibatalkan", dan bila gagal "Gagal memperbarui tanda dikembalikan"; riwayat internal "Dikembalikan" dan "Tanda dikembalikan dibatalkan" (hanya untuk entri sesudah tiket dibatalkan). Catatan riwayat yang tersimpan tidak berubah ("Barang diambil pelanggan"). S-07 menulis Dikembalikan sejak L-77; nota servis tiket batal tidak pernah mencetak baris "Diambil" (hanya nasib DP). Tidak ada peringatan tagihan belum lunas untuk tiket Dibatalkan (tidak terkunci, P18.4).
- Koneksi putus -> pita "Tidak ada koneksi"; tombol menunggu, lalu Coba lagi.
- Sesi habis -> ke S-01, lalu kembali ke S-06.

**Teks tambahan L-95 (permintaan Pemilik 2026-12-10, P41):** tinjauan teks dashboard menemukan label yang tidak menjelaskan dirinya; bunyi berikut menggantikan teks lama di daftar Servis S-04.
- Ringkasan di atas daftar, satu nama di semua lebar layar (tidak ada lagi versi pendek ponsel): "Semua Tiket" (semua tiket sepanjang waktu, bukan hanya bulan ini), "Dikerjakan" (sudah diterima dan belum selesai dikerjakan), "Siap Diambil" (Selesai atau Lunas, unit belum diambil pelanggan), "Selesai" (selesai dikerjakan, termasuk yang sudah dibayar lunas), dan "Nilai Tiket Lunas" (tidak berubah). Tiap kartu membawa penjelasan sebagai tooltip; tooltip hanya tambahan, nama harus terbaca sendiri. Dulu: Total Servis, Dalam Proses, Menunggu Diambil, Selesai / Lunas; di ponsel Total, Proses, Siap ambil, Selesai.
- Sakelar lingkup di atas chip status: "Semua", "Belum beres" (semua tiket kecuali arsip; dulu "Belum tuntas"), "Perlu ditindak" (dulu "Tertahan"; tooltip: "Menunggu terlalu lama: konfirmasi biaya ≥ 2 hari, dikerjakan ≥ 3 hari, atau siap diambil ≥ 7 hari tanpa aktivitas"), lalu tombol "Filter" (dulu "Filter lainnya"). Penanda per baris "Tertahan 3 hari" dan "Perlu ditindaklanjuti" (label estimasi, F-03) tidak diubah di sini; kedua kata itu berdekatan dengan "Perlu ditindak" dan dirapikan di L-97.
- Modal dan profit (hanya Pemilik): di bawah biaya tiket yang punya modal tampil dua label, mis. FM-0001 biaya "Rp 1.500.000", lalu "Modal 850.000" dan "Profit +650.000". Profit hijau, rugi kuning. Di lajur biaya yang sempit kedua label boleh turun ke baris sendiri, tak pernah terpotong. Dulu angkanya tampil tanpa tulisan ("-850.000 +650.000").
- Tombol sparepart di baris tiket yang masih dikerjakan bertulis "+ Part" (dulu ikon chip tanpa tulisan); nama lengkapnya "Tambah sparepart" tetap untuk tooltip dan pembaca layar.

**Teks tambahan L-96 (permintaan Pemilik 2026-12-10, P42):** sisa temuan tinjauan teks dashboard; bunyi berikut menggantikan teks lama di layar yang disebut.
- Cabang: satu kata "Cabang" di semua teks layar, tak ada lagi "Outlet" ("Semua Cabang", "Perbandingan Antar-Cabang", tab Pengaturan "Cabang", "Nama cabang", "Cabang Utama" di wizard, pilihan penerima tugas "Cabang"). Baris "Cabang: Semua cabang" di konsol Dashboard (S-03) dan chip cakupan di kepala Laporan (S-17) hanya tampil bila ada lebih dari satu cabang aktif; dengan satu cabang keduanya tidak ada (isinya hanya mengulang nama usaha). Tanpa baris cabang, "Hari ini" di ponsel duduk sebaris dengan status data. Nama cabang pada data (Pusat Bandung, Cabang Dago) tidak diubah.
- Kartu "Perlu Tindakan" Dashboard (S-03): kalimat berhuruf kapital di awal ("Estimasi menunggu keputusan lebih dari 2 hari", "Unit menunggu diambil"), baris bawah hanya fakta umur ("Tertua 3 hari", "Sejak hari ini"; kartu tanpa umur tak punya baris bawah). Kata tujuan ("Buka antrean servis", "Periksa stok") tidak lagi tampil; panah tetap, dan label pembaca layar tetap menyebut tujuannya. Dulu: "estimasi menunggu ... " huruf kecil, "tertua 3 hari · Buka antrean servis".
- Kalimat panjang di bawah kartu arus kas Dashboard dihapus; penjelasan "arus kas bersih" dan "laba servis" tetap lewat ikon Kamus pada judulnya.
- "Inventori" menjadi "stok": "Periksa stok", "Ambil Sparepart dari Stok", "Stok masih kosong. Tambahkan barang di menu Kasir & Stok.", "Stoknya dikembalikan.", sumber di pemilih sparepart "Stok".
- Absensi (S-16): shift yang belum ditutup bertulis "1 belum absen keluar" (dulu "1 blm tutup").
- Pelanggan (S-10): ringkasan "Semua Pelanggan", "Servis Lebih dari Sekali" (tooltip: "Pelanggan dengan lebih dari satu tiket servis."), dan "Ditampilkan" hanya saat ada pencarian atau chip kategori aktif (tanpa saringan ia mengulang kartu pertama). Satu nama di semua lebar. Kartu memuat "Servis 3x" dan "Nilai Tiket Lunas" (dulu "Servis Lunas"). Kode "ID-xxxxxx" di kartu dan baris dihapus; nomor HP jadi pengenal.
- Supplier (tak punya nomor layar di AFD): kode "VND-xxxxxx" di kartu dihapus.
- Kalkulator (tak punya nomor layar di AFD; kartu rincian hanya terlihat Pemilik dan Admin): baris "Markup dari modal + ongkir" tidak tampil selama modal kosong (dulu bernilai tanda kosong).
- Detail tiket (S-06): tahap yang dilewati bertulis "Dilewati", tegak (dulu "dilewati" miring).
- Daftar Servis (S-04): estimasi "Est. Rp 500.000" memakai warna teks biasa dan berat normal (dulu abu pudar); awalan "Est." tetap, dan tetap tak setebal biaya final.

**Teks tambahan L-97 (permintaan Pemilik 2026-12-11, P43):** penanda per baris di daftar Servis (S-04) disamakan dengan chip "Perlu ditindak", dan satu istilah akuntansi diganti kata biasa.
- Penanda tiket tanpa aktivitas (aturan tiga ambang sama dengan chip "Perlu ditindak"): "3 hari tanpa aktivitas", "9 hari tanpa aktivitas" (dulu "Tertahan 3 hari"). Hanya fakta; tindakannya disebut chip. Tooltip lama "Tidak ada aktivitas pada tiket ini" dihapus karena bunyinya sudah menjelaskan diri.
- Penanda estimasi (F-03.6) menyebut alasannya, tidak lagi satu kalimat untuk dua sebab: "Estimasi menunggu keputusan" (belum diputuskan lebih dari 2 hari) dan "Estimasi ditolak, belum dibatalkan" (ditolak tetapi tiket belum dibatalkan); sama dengan dua kartu "Perlu Tindakan" di Dashboard. Dulu "Perlu ditindaklanjuti" untuk keduanya. Tiket Konfirmasi Biaya yang kena dua aturan menampilkan dua baris: "3 hari tanpa aktivitas" lalu alasan estimasinya.
- "Overhead" menjadi "beban operasional" di semua teks layar dan cetak Laporan (Dashboard, Laporan, Keuangan, Kalkulator, wizard): mis. "Kas naik, laba kotor belum menutup beban operasional", kelompok Keuangan "Beban Operasional" (dulu "Beban Operasional · overhead"), "Rincian beban operasional". Kamus Istilah: judul "Beban Operasional", dan satu kalimat di definisinya menyebut "juga disebut overhead" supaya pencari kata lama tetap menemukannya.

### F-03 Estimasi + persetujuan
**Layar:** S-06, S-04, S-03
**Pemicu:** Teknisi yang ditugaskan menekan "Isi estimasi".
**Alur utama:**
1. Teknisi mengisi hasil diagnosa, estimasi biaya, perkiraan lama pengerjaan; tiket ke Konfirmasi biaya; estimasi siap tampil di kartu "perlu tindakan" Beranda Admin dan Pemilik (P18.22).
2. Admin (atau Teknisi yang ditugaskan) mengabari pelanggan lewat WA (tawaran WA berisi harga muncul sendiri sesudah "Ajukan estimasi", F-05), lalu menekan tombol keputusan di S-06 (L-108, P56.3). Dulu lewat "Ubah Status" dan centang (L-85, P32.2); jalur dialog itu tetap sah (langkah 3 dan 4 di bawah).
3. Disetujui = memilih tahap tujuan Tunggu part atau Pengerjaan di "Ubah Status"; muncul kotak centang wajib "Pelanggan setuju estimasi <jumlah>" dan keterangan "Persetujuan dicatat atas nama <nama> beserta waktunya." Tanpa centang, tombol terapkan menolak dengan "Centang persetujuan pelanggan dulu sebelum memindahkan tiket." Setelah dicentang, aplikasi menulis keputusan Disetujui lebih dulu (server menolak keputusan dan tahap dalam satu penyimpanan), lalu memindahkan tahap.
4. Ditolak oleh Admin/Pemilik = memilih tujuan Dibatalkan di "Ubah Status"; alasan terisi "Estimasi ditolak pelanggan" (bisa disunting; dibuang sendiri bila tujuan berganti dan isinya belum diubah), biaya cek diisi. Ditolak oleh Teknisi (tak boleh membatalkan) = blok "Pelanggan menolak estimasi?" di "Ubah Status" dengan keterangan "Tiket tetap di Konfirmasi biaya. Admin atau Pemilik yang membatalkannya." dan tombol "Catat ditolak"; tiket tetap di Konfirmasi biaya dan tampil di kartu "perlu tindakan" Beranda Admin dan Pemilik untuk dibatalkan (P18.22).

**Teks tambahan L-108 (permintaan Pemilik 2026-12-18, P56): tombol satu ketukan di S-06 untuk tiket Biasa.** Tombol utama di bilah aksi berganti menurut tahap; tanpa popup; "Ubah Status" tetap ada di sebelahnya (Selesai, Batal, dan tujuan lain). Express tidak mendapat tombol ini.
- Diterima: "Mulai diagnosa" (tahap Diagnosa).
- Diagnosa: "Ajukan estimasi <jumlah>" (tahap Konfirmasi biaya; jumlah = estimasi tiket, menjadi biaya yang diajukan). Estimasi kosong: tombolnya "Ajukan estimasi" dan membuka kotak kecil tanpa judul dengan isian "Estimasi (Rp)" dan tombol "Ajukan"; angka kosong atau 0 ditolak dengan "Isi estimasi biaya lebih dulu." Sesudah tersimpan, tawaran WA berisi harga muncul seperti sebelumnya (F-05).
- Konfirmasi biaya, keputusan belum Disetujui: "Pelanggan setuju, mulai dikerjakan" (Pengerjaan), "Pelanggan setuju, tunggu part" (Tunggu part), dan "Pelanggan menolak". Setuju menulis keputusan Disetujui dengan nama dan waktu lalu memindahkan tahap (dua penulisan berurutan seperti centang di dialog), riwayat internal "Estimasi disetujui pelanggan". Menolak: Admin/Pemilik membuka dialog Batal dengan alasan terisi "Estimasi ditolak pelanggan"; Teknisi mencatat ditolak (tiket tetap di Konfirmasi biaya, riwayat "Estimasi ditolak pelanggan"), dan tombolnya hilang sesudah itu.
- Konfirmasi biaya, keputusan sudah Disetujui: "Lanjut dikerjakan" (Pengerjaan) dan "Menunggu part" (Tunggu part).
- Tunggu part: "Lanjut dikerjakan". Pengerjaan: "Menunggu part".
- Pesan sesudah tersimpan: "Status → <tahap>" (sama dengan dialog); persetujuan: "Persetujuan dicatat atas nama <nama>. Status → <tahap>"; ditolak oleh Teknisi: teks "Catat ditolak" yang sudah ada; tiket berubah di perangkat lain sejak halaman dibuka: "Tiket ini berubah di perangkat lain. Tutup lalu buka lagi untuk melihat data terbaru." (tak ada yang ditulis); galat lain: pesan server.
- Tombol tidak tampil bagi Teknisi pada tiket orang lain dan bagi peran yang tak boleh memindahkan ke tahap itu; tahap yang menolak (mis. keputusan estimasi di Konfirmasi biaya) tetap dijaga server. Pesan syarat F-03.7 tetap berlaku untuk jalur dialog.
- Susunan bilah: tombol pertama selalu tampil dan berwarna penuh. Di bilah lebar (>= 48rem) tombol ke-2 dan ke-3 (keputusan estimasi) tampil sebaris dengan angka tagihan, atau turun utuh ke baris kedua bila tak muat; di bilah sempit keduanya pindah ke "Lainnya". Di ponsel tombol pertama pindah ke baris sendiri di bawah angka tagihan dan labelnya boleh dua baris. Notifikasi di halaman ini naik di atas bilah supaya tidak menutupi tombol sampai notifikasinya hilang.

**Teks keputusan estimasi (L-72):**
- Panel Biaya di S-06 menampilkan baris "Estimasi" dengan keterangan: "Menunggu keputusan pelanggan" (tiket di Konfirmasi biaya tanpa keputusan), "Disetujui oleh <nama>, <tanggal jam>", "Ditolak oleh <nama>, <tanggal jam>", "Persetujuan lisan pelanggan (Express), dicatat oleh <nama>", "Klaim garansi, disetujui otomatis", atau "Disetujui (tiket sebelum pencatatan keputusan)" untuk tiket yang sudah melewati Konfirmasi biaya sebelum fitur ini ada. Keterangan ini hanya teks bacaan; tombol "Disetujui" dan "Ditolak" di panel Biaya dihapus di L-85 (P32.2). Keputusan dibuat lewat tombol di S-06 (L-108) atau di "Ubah Status" (alur utama langkah 3 dan 4) dan boleh diganti selama masih di Konfirmasi biaya (Teknisi lewat "Catat ditolak", Admin/Pemilik dengan memindahkan tahap).
- Riwayat internal: "Estimasi disetujui pelanggan" dan "Estimasi ditolak pelanggan" (tidak tampil di S-07).
- Ditolak oleh Admin/Pemilik -> memilih Dibatalkan di StatusModal, catatan terisi "Estimasi ditolak pelanggan" (L-85; tidak ada lagi keputusan Ditolak tercatat terpisah untuk jalur ini, karena tiketnya langsung batal). Ditolak oleh Teknisi -> tiket tetap di Konfirmasi biaya dengan keputusan Ditolak.
- Label di S-04 (L-97): "Estimasi menunggu keputusan" atau "Estimasi ditolak, belum dibatalkan" (dulu satu label "Perlu ditindaklanjuti" untuk keduanya); kartu Beranda Admin dan Pemilik: "estimasi menunggu keputusan lebih dari 2 hari" dan "estimasi ditolak, tiket belum dibatalkan".
- Unit di konter (L-73, P22.2, P22.3): kartu S-03 "unit menunggu diambil" hanya menghitung tiket Selesai atau Lunas yang belum diambil; kartu baru "unit dibatalkan, belum dikembalikan" menghitung tiket Dibatalkan yang belum ditandai dikembalikan dan membuka S-04 dengan saringan "Belum dikembalikan" (chip yang bisa dilepas, seperti "Menunggu diambil"). Strip S-04 "Menunggu Diambil" juga hanya menghitung tiket Selesai atau Lunas; strip tetap empat hitungan di ponsel. Daftar "Unit Menunggu Diambil" di Laporan tidak diubah sampai L-80.
- Badge "Express" di samping nomor tiket (S-04, S-06).

**Alur alternatif / gagal:**
- Pengerjaan sebelum disetujui -> "Estimasi belum disetujui pelanggan. Tandai persetujuan dulu." (pesan server untuk permintaan paksa; di layar, pilihan Tunggu part dan Pengerjaan dari Konfirmasi biaya tidak terkunci, melainkan meminta centang persetujuan).
- Mengubah estimasi yang sudah Disetujui -> "Estimasi sudah disetujui. Selisih biaya diisi di biaya final saat Selesai."
- > 2 hari di Konfirmasi biaya tanpa keputusan, atau Ditolak tetapi belum dibatalkan -> label alasan estimasinya di S-04 (L-97) dan kartu di S-03.
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-04 Halaman tracking pelanggan
**Layar:** S-07
**Pemicu:** Pelanggan membuka link dari WA atau memindai QR tanda terima.
**Alur utama:**
1. Sistem mencari tiket dari kode; jika aktif, menampilkan isi F-04.2 dalam gaya nota (tanpa nama pelanggan dan nama teknisi, P18.8; garansi tampil sebagai tanggal berakhir yang dihitung dari Selesai, garansi 0 tampil "Tanpa garansi", P18.11; kelengkapan di lembar nota, tombol Rute di kartu Kontak Toko, dan teks pemberitahuan privasi di bagian bawah jika diisi, L-77).
2. Halaman tidak berubah sendiri; pelanggan memuat ulang untuk melihat tahap terbaru (P18.12).
3. Riwayat (Alur servis) hanya memuat nama tahap dan waktunya (L-77, P27.1): catatan penanganan, alasan batal, biaya cek, jumlah DP yang dikembalikan, dan nama staf tidak dikirim server ke halaman ini. Entri "Diperbarui" tanpa arti bagi pelanggan tidak ditampilkan. Tiket Dibatalkan yang unitnya sudah dikembalikan memakai nama Dikembalikan (cap, riwayat, dan kalimat langkah berikut), bukan Diambil (P22.1, F-04.8).
4. Masa aktif link (L-77, G-24, P18.11, P27.3): belum Diambil dan bukan Dibatalkan = aktif. Sesudah Diambil = aktif sampai 30 hari setelah tanggal yang lebih akhir antara garansi terpanjang (jasa atau sparepart, dihitung dari Selesai) dan hari Diambil; jadi garansi 0 atau garansi yang habis sebelum Diambil = 30 hari setelah Diambil. Dibatalkan atau Dikembalikan = aktif sampai 30 hari setelah Dibatalkan. Tanggal dihitung menurut WIB dan hari terakhirnya masih aktif. Link yang lewat masa aktif, kode yang tak terdaftar, dan kode yang salah bentuk dijawab server dengan bentuk yang sama (tanpa data tiket, hanya kontak toko), sehingga pelanggan tidak bisa membedakannya.
5. Kaki halaman (L-89, P35.1, F-04.9): tulisan "NUARA SERVICE" lalu tautan kecil "Kunjungi nuaraservice.my.id" ke website Nuara. Dibuka di tab baru, tidak mengirim alamat halaman sebagai referrer. Tampil di semua keadaan halaman, termasuk link tidak aktif. Bukan tombol aksi: Chat WhatsApp dan Rute tetap aksi utama.

**Alur alternatif / gagal:**
- Kode salah atau link kedaluwarsa (masa aktif di F-04.4; garansi dari Selesai, P18.11) -> "Link ini tidak ditemukan atau sudah tidak aktif." + "Tanyakan status servismu lewat WhatsApp." + tombol "Chat WhatsApp" (pesan awal "Halo <toko>, saya ingin menanyakan status servis saya. Link lacak saya sudah tidak aktif.") + petunjuk mencocokkan kode dengan nota. Bila toko belum mengisi nomor WA, tombol dan kalimat "Tanyakan ..." tidak tampil, hanya petunjuk mencocokkan kode (L-77). Berlaku untuk semua alamat lacak (`lacak.nuaraservice.my.id/<kode>` dan `/t/<kode>`). Alamat nomor urut (`/track?org=&no=`) dihapus di L-83 (P31.2); di host lacak, jalur yang bukan kode (mis. `/`, `/masuk`) juga dijawab dengan pesan ini.
- Koneksi putus -> halaman terakhir tetap tampil + "Koneksi terputus. Muat ulang untuk melihat status terbaru."
- Sesi habis -> Tidak berlaku (tanpa login).

**Teks layar S-07** (menyapa "kamu"; kunci i18n `tracking.*`, diperbarui 2026-11-24 di L-56):
- Janji di kepala nota: "Pantau perbaikan perangkatmu di sini."
- Lembar nota: judul "Nota Servis"; isian "Perangkat" dan "Jenis"; satu cap bulat berisi tahap sekarang dan "Diperbarui <kapan>"; satu kalimat langkah berikut per tahap, mis. "Unit sedang ditangani teknisi. Tidak ada yang perlu kamu lakukan. Buka halaman ini lagi nanti untuk perkembangan terbaru." dan "Menunggu persetujuanmu atas estimasi biaya. Hubungi toko untuk melanjutkan atau membatalkan pengerjaan."
- Lembar pelanggan: "Garansi" dengan baris Jasa dan Sparepart ("s/d <tanggal>" atau "Tanpa garansi"). Rangkap teal: "Alur servis". Kartu: "Kontak Toko" dengan tombol "Chat WhatsApp", "Catatan Toko", dan "Syarat & Ketentuan" (tertutup).
- Teks baru L-77 (kunci `tracking.*`): isian "Kelengkapan dititipkan" di lembar nota, di bawah Perangkat dan Jenis, hanya bila diisi; tombol "Rute" di kartu Kontak Toko di samping "Chat WhatsApp" (membuka Google Maps ke titik lokasi workshop dari Pengaturan > Outlet; titik kosong = Maps mencari alamat toko; tombol tidak tampil bila titik dan alamat sama-sama kosong, P27.2); blok "Pemberitahuan privasi" di bagian paling bawah kartu Kontak Toko berisi teks yang ditulis Pemilik (Pengaturan > Nota & Struk, L-70), tidak tampil bila kosong. Tiket Dibatalkan yang sudah dikembalikan: cap "Sudah Dikembalikan", riwayat "Dikembalikan" dan "Tanda dikembalikan dibatalkan", dan kalimat langkah "Unit sudah dikembalikan dari toko. Tidak ada lagi yang perlu kamu lakukan."
- Gagal: "Status servis belum bisa dimuat." + "Biasanya karena koneksi internet sedang lemah. Nomor yang kamu masukkan tidak berubah, cukup coba lagi." + tombol "Coba lagi". Batas laju: "Terlalu banyak permintaan lacak dari jaringan ini." + "Tunggu sekitar satu menit, lalu coba lagi. Kodenya tidak salah." Untuk alamat kode, kalimat "Link ini tidak ditemukan atau sudah tidak aktif." berlaku sejak L-77 (menggantikan "Kode <x> tidak ditemukan."); "Nomor <x> tidak ditemukan." hanya tersisa di pratinjau lokal `/dev/lacak` sejak alamat nomor urut dihapus (L-83).
- Teks Syarat & Ketentuan memakai kunci `terms.*` yang sama dengan nota cetak dan masih menyapa "Anda" (G-07).

### F-05 Kabar status ke WA
**Layar:** S-06, S-04
**Pemicu:** Admin/Pemilik menekan tombol "Kirim link tracking" (Diterima), "Kabari siap diambil" (Selesai), atau "Minta ulasan" (Diambil); atau, sejak L-85 (P32.4 sampai P32.6), dialog WhatsApp terbuka sendiri sesudah status disimpan (daftar di bawah). Teknisi tidak melihat tombol ini dan perubahan status oleh Teknisi tidak memicu apa pun.
**Penawaran sesudah status berubah (L-85):**
- Tahap yang menawarkan, dengan template yang terpilih: Konfirmasi biaya (Konfirmasi Biaya; tidak untuk tiket Express karena tidak melewati tahap itu), Selesai (Selesai), Diambil (Diambil), Dibatalkan (Batal). Tahap Tunggu part (sejak L-108, P56.4; halaman lacak sudah menampilkan tahapnya), Diagnosa, Pengerjaan, Lunas tanpa serah, Dikembalikan, dan "Mundurkan tahap" tidak menawarkan.
- Pemicu Diambil: tombol "Tandai diambil" di S-04 dan S-06, serta Ubah Status yang menyelesaikan tiket Express sekaligus Lunas dan diambil. Panel "Unit diserahkan" (stempel dan tombol Cetak nota) tidak lagi muncul sebagai perantara; Cetak nota tetap lewat tombol Cetak. Melepas tanda diambil tidak menawarkan apa pun.
- Dialog yang sama dengan tombol WhatsApp biasa, hanya template sudah terpilih dan footer diawali tombol "Lewati" (menutup dialog tanpa mengirim). Pengiriman tetap dicatat seperti langkah 2 di bawah; menutup atau melewati tidak mencatat apa pun.
- Hanya Admin dan Pemilik, yaitu peran yang melihat nomor pelanggan (F-05.1). Tidak ada penanda baru "belum dikabari" untuk status yang diubah Teknisi; Admin memakai tombol WhatsApp manual (P32.6).
- Serah dengan sisa tagihan (HandoverModal, L-74b; L-93, P39): dialog terbuka otomatis dengan template "Diambil, kurang bayar" terpilih, bukan "Diambil" yang berbunyi lunas. Bunyi bawaan: "Halo <nama>, unit <perangkat> (No. Servis <no>) sudah diambil." / "Sisa tagihan <sisa> belum dibayar. Pembayaran dapat dilakukan di <toko>." / "Riwayat servis dapat dilihat di: <tautan>" (baris tautan hilang bila kode lacak belum ada). Tanpa tenggat, denda, atau garansi. Tab "Diambil", "Selesai", dan "Ingatkan Ambil" tidak tampil untuk tiket yang diserahkan dengan sisa (P39.4; ketiganya berbunyi lunas atau siap diambil), dan tab "Diambil, kurang bayar" hanya tampil untuk tiket itu; dialog yang dibuka dari tombol WhatsApp biasa pada tiket itu juga mulai di tab tersebut. Tiket yang sudah Lunas sebelum diserahkan tidak berubah: tawaran tetap "Diambil".
**Alur utama:**
1. Sistem menyusun pesan dari template + nomor tiket + link tracking (atau link ulasan).
2. Sistem mencatat jenis pesan, staf, waktu (riwayat internal tiket: "Pesan <jenis> dikirim", mis. "Pesan Selesai dikirim" oleh Admin Sari); lalu membuka `wa.me/<62xx>?text=...` di tab baru. Pencatatan mendahului pembukaan WhatsApp (L-76).
3. Staf menekan kirim di WhatsApp; penanda "Link belum dikirim" hilang dari S-06 dan kartu S-03 begitu pesan Diterima tercatat. Penanda hanya hilang lewat pengiriman dari aplikasi (P26.1), dan hanya tiket yang belum diambil dan belum dibatalkan yang ditandai; tiket dari sebelum fitur ini dianggap sudah dikabari.
4. Kartu S-03 "tiket, link tracking belum dikirim" (hitungan, dengan umur tertua) membuka S-04 dengan saringan "Link belum dikirim" (chip yang bisa dilepas). Penanda "Link belum dikirim" tampil di detail tiket S-06 untuk Admin dan Pemilik.

**Alur alternatif / gagal:**
- Link ulasan belum diisi -> tab "Minta ulasan" tidak tampil; Pemilik melihat "Isi link ulasan Google di Pengaturan." di dialog WhatsApp (L-76, P26.2). "Minta ulasan" adalah tab terpisah; pesan "Diambil" tetap ucapan terima kasih dan garansi.
- WhatsApp tidak terbuka -> tombol "Salin pesan" menyalin teks lengkap (notifikasi "Pesan disalin"; bila gagal "Gagal menyalin pesan"). Menyalin tidak dihitung sebagai terkirim.
- Koneksi putus -> pencatatan gagal: "Belum tercatat. Cek koneksi, lalu tekan lagi." (WhatsApp tidak dibuka).
- Kode lacak belum termuat (L-83) -> pesan Diterima belum bisa dikirim: "Kode lacak belum termuat. Pesan Diterima bisa dikirim setelah tautannya ada." Pesan lain tetap bisa dikirim; template yang memuat `{tautan}` kehilangan baris tautannya, bukan berisi alamat kosong. Tombol "Salin tautan lacak" nonaktif selama itu.

### F-06 Cetak tanda terima
**Layar:** S-06, S-08
**Pemicu:** Tombol "Cetak tanda terima" di S-06 (juga ditawarkan setelah tiket dibuat).
**Alur utama:**
1. S-08 terbuka dengan tata letak 58 atau 80 mm (Pengaturan) dan dialog cetak browser otomatis.
2. Laptop: pilih printer USB. Android: pilih print service RawBT.
3. Isi nota servis (L-78, P18.10, P28): sesudah "Pelanggan" ada baris "No. WA" berisi nomor pelanggan berbentuk lokal, empat digit per kelompok ("0812 3456 7890"; nomor yang tak bisa diseragamkan dicetak apa adanya). Baris uang memuat Biaya, Diskon (bila ada), DP, dan Sisa ditebalkan; tanpa DP dan dengan diskon, "Tagihan" yang ditebalkan. Rincian pembayaran per tanggal dan akun kas tidak dicetak. Di bawah S&K ada blok berjudul "PRIVASI" berisi teks dari Pengaturan > Nota & Struk (L-70); teks kosong = judul dan blok tidak dicetak. Untuk Teknisi nomor pelanggan kosong (L-71b), jadi baris "No. WA" tidak tercetak. Semua tinta hitam di kertas putih; tanpa abu.

**Alur alternatif / gagal:**
- Printer gagal -> tutup dialog, tekan "Cetak ulang" di S-06 kapan saja.
- Kode lacak belum termuat (L-83) -> tombol cetak menunggu sebentar; bila kodenya gagal dimuat, nota tetap tercetak tanpa QR dan alamat lacak (alamat nomor urut tidak dicetak lagi, P31.2). QR dan alamat memakai host lacak `lacak.nuaraservice.my.id/<kode>` bila sudah dipasang (L-44), selain itu `<host aplikasi>/t/<kode>`.
- Koneksi putus -> S-08 tidak termuat: "Tidak ada koneksi. Coba lagi."
- Sesi habis -> ke S-01, lalu kembali ke S-08.

### F-07 Catat pembayaran
**Layar:** S-06, S-09, S-15, S-20
**Pemicu:** Tombol "Catat pembayaran" di S-06.
**Alur utama:**
1. Admin melihat tagihan (jika sudah ditetapkan), sudah dibayar, sisa; mengisi nominal lalu membaginya ke satu atau beberapa akun kas; diskon diisi selama tahap Selesai lewat tombol "Beri diskon" di panel Biaya (L-74, P23.2).
2. Sistem menyimpan pembayaran + mutasi kas (jenis DP sebelum Selesai, pelunasan mulai Selesai); jika sisa = 0, label "Lunas".
3. Jika dibayar melebihi tagihan, S-06 menampilkan "Kelebihan bayar Rp<x>" dan tombol "Kembalikan kelebihan" (pilih akun kas, nominal sampai sebesar kelebihan).
4. Tawarkan "Cetak nota" (S-09) atau "Kirim nota via WA".

```mermaid
flowchart TD
  A["Tekan Diambil"] --> B{"Sisa tagihan?"}
  B -- "0" --> C["Tahap berpindah"]
  B -- "Kurang bayar" --> D["Admin atau Pemilik isi alasan"]
  D --> E["Tahap berpindah, Pemilik diberi tahu"]
  B -- "Kelebihan bayar" --> G["Kembalikan kelebihan dulu"]
  G --> A
```

**Alur alternatif / gagal:**
- Nominal melebihi sisa (setelah tagihan ditetapkan) -> "Melebihi sisa tagihan Rp<sisa>."
- Split tidak sama -> "Jumlah per akun kas (Rp<x>) belum sama dengan nominal (Rp<y>)."
- Diskon melebihi sisa tagihan -> "Diskon melebihi sisa tagihan Rp<x>." (sisa = biaya final dikurangi DP, P23.3).
- Diskon (L-74, P23): tombol "Beri diskon" (Admin dan Pemilik; "Ubah diskon" bila sudah ada) di panel Biaya S-06, hanya selama tahap Selesai dan setelah biaya final ada. Dialog berjudul "Diskon servis" dengan isi "Biaya final Rp<x>, DP Rp<y>. Diskon maksimal Rp<z>.", kolom "Diskon (Rp)", pratinjau "Tagihan Rp<a> · sisa Rp<b>", tombol "Simpan diskon", "Hapus diskon" (bila sudah ada), dan "Batal". Panel Biaya menampilkan baris "Diskon" (− Rp<x>, di bawahnya "oleh <nama> · <tanggal>") dan baris "Tagihan" (biaya final dikurangi diskon) bila ada diskon; "Sisa" memakai tagihan itu. Notifikasi "Diskon disimpan" dan "Diskon dihapus". Riwayat internal: "Diskon Rp<x> oleh <nama>" dan "Diskon dihapus (Rp<x>)". Nota menambah baris "Diskon"; pesan WA memakai tagihan setelah diskon. Dikunci begitu tiket Lunas (koreksi lewat "Koreksi biaya"). Mundur dari Selesai menghapus diskon: dialog mundur menambah "Diskon dihapus; isi lagi bila perlu." Pesan server: "Diskon hanya bisa diisi saat tiket Selesai.", "Hanya Admin atau Pemilik yang bisa memberi diskon.", "Isi biaya final dulu sebelum memberi diskon.", "Diskon melebihi sisa tagihan Rp<x>.". Pesan di dialog: "Isi diskon dengan angka bulat, 0 atau lebih." dan, bila gagal menyimpan, "Gagal menyimpan diskon". Tanpa DP, baris "Tagihan" di nota ditebalkan; dengan DP, "Sisa" yang ditebalkan. Pesan WA dengan diskon: "Biaya servis", "Diskon: -Rp<x>", lalu "Total tagihan"
- Pembayaran salah -> "Batalkan pembayaran" + alasan; saldo kembali; catat ulang.
- Lunas dengan biaya final Rp 0 (L-101, P48): alasan wajib hanya saat tiket MENJADI Lunas, lewat tombol "Lunas & serahkan", pelunasan biasa, atau Express "langsung lunas". Dialog berjudul "Biaya final Rp 0?" dengan isi "Tiket tercatat gratis: tidak ada tagihan dan tidak ada pemasukan. Tulis alasannya.", kolom "Alasan (wajib)" (petunjuk "mis. perbaikan ulang tanpa biaya", paling banyak 200 huruf), tombol "Ya, gratis" dan "Batal". Kolom kosong ditolak dengan "Isi alasan biaya Rp 0." dan tiket tidak berubah. Alasan tersimpan di riwayat internal tiket, tanpa kolom baru: "Biaya final Rp 0: <alasan>", dengan nama pengisi dan waktunya, tepat sesudah entri Lunas. Server ikut menolak pelunasan Rp 0 tanpa entri alasan itu, dengan pesan yang sama, sehingga bundel lama atau jalur selain form tak bisa melewatinya. Selesai dengan biaya Rp 0 yang belum dilunasi tetap memakai dialog konfirmasi lama ("Ya, gratis" tanpa alasan), karena uang baru dianggap tidak masuk saat Lunas. Tiket klaim garansi dikecualikan. Contoh: FM-0214 Bu Rina, ganti kabel, Selesai Rp 0; Admin menekan "Lunas & serahkan", mengisi "Ganti kabel, perbaikan ulang tanpa biaya"; Riwayat tiket memuat "Biaya final Rp 0: Ganti kabel, perbaikan ulang tanpa biaya" dan tak ada pemasukan baru.
- Koreksi Biaya ke Rp 0 (L-101, P48.3; hanya Admin dan Pemilik): tiket Lunas yang biayanya dikoreksi dari angka di atas Rp 0 menjadi Rp 0 (bukan klaim garansi) menampilkan kolom "Alasan (wajib)" tepat di bawah nominal. Kosong ditolak dengan "Isi alasan biaya Rp 0."; entri riwayat internal "Biaya final Rp 0: <alasan>" ditulis sesudah entri "Koreksi biaya final: Rp<a> → Rp 0", dan server menolak tanpa entri itu. Koreksi ke angka lain, dan tiket lama yang sudah Lunas Rp 0 tanpa alasan, tak berubah (alasan tiket lama diisi manual di L-104).
- Diambil saat kurang bayar (L-74b, P23.4) -> dialog "Serahkan dengan sisa tagihan?" dengan isi "<nomor tiket> masih punya sisa tagihan Rp<x>.", kolom "Alasan (wajib)" (kosong ditolak: "Isi alasan serah dengan sisa tagihan."), tombol "Serahkan". Tanpa antre izin: Admin dan Pemilik langsung menyerahkan, alasannya tercatat di riwayat internal ("Diserahkan dengan sisa tagihan Rp<x>: <alasan>"; entri "Barang diambil pelanggan" tetap seperti biasa), dan Pemilik diberi tahu lewat kartu Beranda (teks di bagian Kejadian). Pesan server: "Isi alasan serah dengan sisa tagihan." Tiket Dibatalkan tidak dikunci dan tidak perlu alasan (P18.4). Sesudah tersimpan, dialog WhatsApp terbuka dengan pesan "Diambil, kurang bayar" (F-05, L-93, P39).
- Diambil saat kelebihan bayar -> "Ada kelebihan bayar Rp<x>. Kembalikan dulu."
- Pengembalian lebih besar dari kelebihan -> "Pengembalian melebihi kelebihan bayar Rp<x>."
- Pengembalian melebihi saldo akun -> "Saldo <akun> tinggal Rp<x>." (pilih akun lain atau pindah saldo dulu).
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-08 Kelola akun staf
**Layar:** S-18, S-01, S-02
**Pemicu:** Pemilik menekan "Tambah staf" atau memilih staf di S-18.
**Alur utama:**
1. Pemilik mengundang staf lewat email (nama, email, peran, jadwal kerja); staf membuka undangan, mendaftar, dan masuk di S-01 dengan email dan password (P18.6).
2. Pemilik bisa mengubah peran/jadwal, "Reset password" (tautan pemulihan ke email staf), "Nonaktifkan" (konfirmasi; permintaan berikutnya dari sesi staf itu ditolak), atau "Aktifkan kembali".

**Alur alternatif / gagal:**
- Email sudah terdaftar -> pesan bawaan aplikasi (P18.6).
- Login salah dan pembatasan percobaan -> pesan bawaan aplikasi (P18.6).
- Pemilik menonaktifkan atau mengubah peran akunnya sendiri -> "Pemilik tidak bisa menonaktifkan atau mengubah peran akunnya sendiri."
- Akun nonaktif mencoba login -> "Akun ini sudah dinonaktifkan. Hubungi Pemilik."
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-09 Stok sparepart
**Layar:** S-12, S-13, S-06, S-04, S-03
**Pemicu:** Admin menambah barang/barang masuk di S-12/S-13; Teknisi menekan "Pakai sparepart" di S-06, atau "+ Part" ("Tambah sparepart", L-95) di baris tiket S-04 / daftar tiket Teknisi di S-03.
**Alur utama:**
1. Barang masuk: jumlah, harga beli, akun kas -> stok bertambah, harga modal dihitung ulang, uang keluar tercatat.
2. Pakai sparepart di tiket (dari S-06, atau dialog cepat di S-04/S-03 tanpa membuka detail): cari barang, isi jumlah -> stok berkurang, modal tiket bertambah (terlihat Pemilik); dialog tertutup dan baris tiket tetap di tempatnya.
3. Tidak ada di stok -> "Pembelian Luar" (tombol di panel Sparepart detail tiket, dan tab "Pembelian Luar" di pemilih sparepart; hanya Pemilik dan Admin): isi keterangan pembelian, **jenis part**, harga beli, akun kas (L-102, P49). Jenis part diketik bebas dengan saran: kolom "Jenis part" (petunjuk "mis. LCD, baterai, kabel flexi") ada di bawah keterangan, dengan baris saran "Jenis part sebelumnya:" berisi kategori barang di Stok dan jenis yang pernah dipakai di pembelian luar, paling sering dulu. Ejaan disamakan dengan yang sudah ada ("lcd" dan "LCD " menjadi "LCD", sama seperti merek, P46.2); jenis baru ditulis apa adanya, dirapikan spasinya, maksimal 60 huruf.
4. Batal dipasang -> "Kembalikan" (selama tiket belum Diambil atau Dikembalikan).
5. Laporan, kartu "Part Terpakai di Servis" (L-102, P49): pembelian luar dihitung per jenis part sebagai baris sendiri, terpisah dari part stok walau namanya sama. Bunyi baris: "LCD · pembelian luar · Rp 1.350.000" dengan jumlah "3x" di kanan; baris lama tanpa jenis: "Belum digolongkan · pembelian luar · Rp 35.000" dengan "1x". Tiket Dibatalkan ikut dihitung karena uangnya sudah keluar dan part tidak kembali ke stok (P49.4). Cetak Laporan memakai bunyi yang sama.
6. Rapikan inventaris (L-103, P50; hanya Pemilik dan Admin, karena modal tak terlihat peran lain, F-09.8): barang berharga modal Rp 0 ditandai di Kasir & Stok. Kartu barang memuat chip netral "Modal belum diisi" di bawah nama (bukan warna peringatan; warna kartu tetap hanya untuk Menipis dan Habis). Strip ringkasan di atas daftar mendapat sel "Modal belum diisi" dengan jumlahnya, di antara Habis dan Nilai Stok; sel hanya ada bila ada barang bermodal Rp 0. Diketuk, daftar hanya menampilkan barang itu; diketuk lagi, kembali ke Semua. Begitu modal barang terakhir terisi, sel hilang dan daftar kembali ke Semua dengan sendirinya. Di form barang, bila Harga Modal Rp 0 dan stok yang masuk tidak dibeli (modal pembelian dihitung dari pembelian), di bawah kolom Harga Modal tampil petunjuk "Modal belum diisi: laba barang ini terhitung penuh". Stok minimum tetap diisi per barang, tanpa nilai bawaan. Alamat `/pos?stock=nocost` (tautan dari kartu Laporan, F-12 butir 11) membuka halaman dengan saringan ini sudah tertekan; selain Pemilik dan Admin, atau bila tak ada barang bermodal Rp 0, saringan kembali ke Semua.

**Alur alternatif / gagal:**
- Jumlah > stok -> "Stok <nama> tinggal <n>." di pemilih sparepart dan Kasir; server menolak dengan "Stok <nama> tinggal <n>, diminta <m>." dan koreksi stok yang membuatnya negatif dengan "Stok <nama> tinggal <n>, perubahan <d> membuatnya negatif." (L-81, P18.25).
- Saldo akun kurang (barang masuk, beli dadakan, ubah modal tiket, bayar gaji, pembelian PO) -> "Saldo <akun> tidak cukup (tersisa Rp<x>)." ditolak di layar dan di server (L-81, P18.26).
- Koreksi stok tanpa alasan -> "Tulis alasan koreksi (rusak, hilang, salah hitung)."
- Harga Modal Rp 0 saat menyimpan barang -> tidak ditolak, hanya petunjuk di atas (L-103, P50.2): barang titipan atau retur yang modalnya belum diketahui tetap bisa dicatat; chip dan sel di Kasir & Stok menjadi pengingat sampai modal diisi. Mengisi modal tidak mengubah laba tiket atau penjualan yang sudah tercatat (baris menyimpan salinan modal saat dipakai).
- Pembelian luar tanpa jenis part, baru atau diubah -> "Isi jenis part." di form (L-102, P49.2). Server tidak menolak jenis kosong supaya bundel aplikasi lama dan pemulihan cadangan tetap bisa mencatat; baris lama tanpa jenis tampil "Belum digolongkan" di Laporan sampai penyesuaian data lama (L-104).
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-10 Absensi staf
**Layar:** S-16, S-03
**Pemicu:** Staf menekan "Absen masuk"/"Absen pulang".
**Alur utama:**
1. Browser meminta lokasi; server menghitung jarak ke titik workshop dan menyimpan absen beserta jaraknya jika dalam radius 100 m. Koordinat tidak disimpan, hanya jarak dalam meter (L-79, P29.1).
2. Tampil notifikasi "Masuk 08.02, lokasi terverifikasi", ditambah " · Terlambat 12 menit" bila jam masuk melewati jadwal hari itu + toleransi. Menit terlambat dihitung dari jam masuk jadwal, bukan dari batas toleransi: jadwal 09.00, toleransi 10 menit, absen 09.20 = "Terlambat 20 menit"; absen 09.10 tidak terlambat. Dihitung server (WIB), tidak bisa dipalsukan klien, dan ikut dihitung ulang bila Pemilik mengoreksi jam masuk.
3. Jadwal kerja (L-79, F-08.2): Pemilik mengisinya per staf di Pengaturan > Tim, tombol "Jadwal", satu baris per hari Senin sampai Minggu dengan "Masuk" dan "Pulang"; hari tanpa jam = libur. Hari libur atau staf tanpa jadwal: absen tetap tercatat hadir dan tidak pernah terlambat (P29.2). Toleransi dari Pengaturan > Operasional (boleh 0).
4. Staf melihat riwayat bulan ini; Pemilik melihat rekap semua staf, mengisi jam pulang yang lupa, atau mencatat absensi manual (wajib alasan). Di riwayat, baris terlambat memakai tanda "Terlambat 20 mnt" dan baris tanpa verifikasi lokasi memakai tanda "Lokasi tidak terverifikasi"; Pemilik juga melihat "<jarak> m dari workshop". Di rekap, di bawah angka hadir tiap staf tampil "<n> terlambat" dan "<n> lokasi tidak terverifikasi" bila ada.

**Alur alternatif / gagal:**
- Izin lokasi ditolak/GPS gagal -> absen tetap tersimpan, notifikasi "Masuk 08.02, lokasi tidak terverifikasi" dan tanda "Lokasi tidak terverifikasi" di riwayat (tanpa pesan galat). Berlaku juga untuk absen pulang.
- Di luar radius -> absen ditolak "Posisi <jarak> m dari workshop. Absen hanya bisa dalam radius 100 m." (masuk dan pulang). Radius tetap 100 m, tidak bisa diubah di Pengaturan > Outlet.
- Sudah absen masuk -> "Sudah absen masuk pukul <jam>."
- Absen ditulis tanpa tombol (lewat API, bukan "Absen masuk"/"Absen pulang") oleh staf selain Pemilik (L-83) -> jam masuk dan pulang tetap jam server, bertanda "Lokasi tidak terverifikasi"; tanggal selain hari ini ditolak "Absen hanya untuk hari ini."
- Titik workshop belum diset -> absen tersimpan tanpa verifikasi (tanda "Lokasi tidak terverifikasi"); di Pengaturan > Outlet kartu titik lokasi memuat "Titik lokasi workshop belum diatur. Absen tersimpan tanpa verifikasi lokasi."
- Jadwal salah isi di Pengaturan > Tim -> "Isi jam masuk dan pulang, atau kosongkan keduanya." dan "Jam pulang harus sesudah jam masuk."; tersimpan -> "Jadwal kerja disimpan".
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-11 Catat pengeluaran
**Layar:** S-15
**Pemicu:** Admin menekan "Catat pengeluaran" atau "Pindah saldo"; Pemilik juga "Koreksi saldo".
**Alur utama:**
1. Isi tanggal, nominal, akun kas, keterangan (atau akun asal, akun tujuan, nominal) -> tersimpan, saldo berubah.
2. S-15 menampilkan mutasi per hari per akun dan saldo saat ini.
3. Susunan layar (L-94, P40; menggantikan susunan A dari L-92): strip sel sama tinggi berisi Total saldo (sel pertama, dengan jumlah wallet) dan satu sel per akun kas (nama dan saldo). Mengetuk sel akun menyaring Buku Kas ke akun itu (sel bertanda); saat tersaring, Total menjadi tombol "Semua wallet" yang melepas saringan. Di bawahnya kartu bulan: Pemasukan − Pengeluaran = Arus Kas Bersih (negatif: latar peringatan), dan tombol "Rincian saldo". Rincian saldo = tabel Wallet, Awal, Masuk, Keluar, Transfer, Saldo per akun dengan baris Total, lalu catatan kaki: "Masuk dan keluar di tabel ini termasuk arus di luar arus kas: masuk Rp<a> (<kategori>), keluar Rp<b> (<kategori Rp..., ...>). Tanpa itu angkanya sama dengan Pemasukan dan Pengeluaran di atas." (masuk dan keluar terpisah, tanpa jumlah gabungan; hilang bila tak ada arus itu). Rincian terbuka sendiri di layar lebar dan tertutup di ponsel; di ponsel tiap akun menjadi satu blok bertumpuk (Awal, Masuk, Keluar, Transfer, Saldo) tanpa geser ke samping. Nol di Masuk dan Keluar tampil "0", Transfer nol tampil "–" per akun dan "0" di Total. Di bawahnya aksi: layar lebar = Pengeluaran (utama), Pemasukan, Transfer, Bayar Gaji, Hitung saldo berbaris langsung; ponsel = Pengeluaran, Pemasukan, dan menu "Lainnya" (Transfer, Bayar Gaji, Hitung saldo). Awal hanya untuk bulan berjalan (bulan lalu: kolom Awal hilang dan kolom terakhir berjudul "Saldo sekarang") dan bukan untuk akun milik seluruh usaha di tampilan semua cabang (tampil "–", dengan catatan "mutasi cabang ini").

**Alur alternatif / gagal:**
- Saldo kurang -> "Saldo <akun> tidak cukup (tersisa Rp<x>)." Pengeluaran yang melebihi saldo akun ditolak, tidak lagi diperingatkan sekali lalu boleh disimpan (L-81, P18.26). Berlaku untuk pengeluaran baru dan untuk mengubah pengeluaran (nominal naik atau pindah akun, dihitung selisihnya), barang masuk, beli dadakan, bayar gaji, dan pembelian PO; pindah saldo dan pengembalian kelebihan bayar sudah menolak sebelumnya. Pesan di bawah kolom nominal; saldo yang sudah minus tetap menolak setiap uang keluar berikutnya ("tersisa Rp -<x>").
- Salah input -> "Batalkan" + alasan, lalu catat ulang.
- Koreksi saldo tanpa alasan -> "Tulis alasan koreksi saldo."
- Koreksi yang membuat saldo minus -> "Saldo <akun> tidak boleh minus."
- Saldo akun, pemasukan, dan pengeluaran ditulis langsung lewat API, bukan lewat layar Keuangan (L-83) -> ditolak "Saldo akun hanya berubah lewat transaksi di menu Keuangan." atau "Pemasukan dan pengeluaran hanya dicatat lewat menu Keuangan."; akun kas baru dengan saldo awal minus -> "Saldo awal akun tidak boleh minus."
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-12 Laporan keuangan bulanan
**Layar:** S-17
**Pemicu:** Pemilik membuka S-17 dan memilih bulan (default bulan berjalan).
**Alur utama:**
1. Tampil omzet, biaya barang, pengeluaran, profit, jumlah tiket per status, tiket per jenis perangkat, kinerja teknisi, masing-masing dengan selisih dari bulan lalu.
2. Dasar bulan (L-80, P18.27, P30): omzet dan biaya barang sebuah tiket masuk ke bulan unit DIAMBIL (tiket Dibatalkan atau Dikembalikan: bulan Dibatalkan), bukan bulan Selesai. Contoh: HP Pak Budi biaya Rp450.000, Selesai 28 Nov, Diambil 3 Des masuk Laporan Desember, bukan November. Tiket Selesai yang belum diambil belum masuk omzet; kartu "Laba per Kategori Perangkat" memberi tahu jumlahnya: "<n> unit selesai belum diambil, belum masuk omzet." Tiket yang tanda ambilnya dibatalkan keluar dari bulan itu sampai diambil lagi. Beranda ("laba servis hari ini" dan "bulan ini") memakai aturan yang sama, jadi angkanya sama dengan Laporan (P30.1). Laba akhir tetap seperti sebelumnya: dipotong beban langsung dan overhead, overhead bulan berjalan ditaksir dari rata-rata tiga bulan dan diberi tanda taksiran (P18.28).
3. Kartu "Tiket per Tahap" (menggantikan "Tahapan Servis (tiket masuk periode ini)"): lima baris Masuk, Selesai, Diambil, Dibatalkan, Dikembalikan; tiap baris menghitung tiket menurut TANGGAL tahap itu di dalam periode, bukan status tiket sekarang (P18.39). Tiket masuk 29 Okt dan selesai 3 Nov dihitung Masuk di Oktober dan Selesai di November. Dikembalikan = tiket Dibatalkan yang unitnya sudah diserahkan kembali, tanggalnya hari ditandai dikembalikan. Judul kartu: "Tiket per Tahap (menurut tanggal tahap)"; kosong: "Belum ada tiket pada periode ini".
4. "Performa Teknisi" dihitung dari tiket yang Diambil dalam periode (omzet, laba, median hari dari masuk sampai selesai); label "urut laba · diambil periode ini"; kosong: "Belum ada unit diambil". "Laba per Kategori Perangkat" berlabel "Diambil periode ini"; kosong: "Belum ada unit diambil".
5. Kartu "Unit Menunggu Diambil" tetap memuat tiket Selesai dan Lunas yang belum diambil serta tiket Dibatalkan yang belum dikembalikan; kolom status tiket batal menulis "Belum dikembalikan" (P30.2). Keterangan kartu: "Unit selesai atau batal yang belum diambil pelanggan, tertua dulu".
6. Kepala laporan (L-95, P41), tiga baris: vonis "Arus kas bersih Rp 1.600.000."; hitungan berlabel "Pemasukan Rp 6.450.000 − Pengeluaran Rp 4.850.000 = Rp 1.600.000"; lalu catatan pembanding di baris sendiri: tanpa periode sebelumnya "Belum ada periode sebelumnya untuk dibandingkan.", dengan periode sebelumnya "Pembanding <rentang tanggal>: <arus kas bersih periode itu>" (vonis menambah "lebih baik" atau "lebih buruk" dan persennya). Dulu rumus dan catatan disambung satu baris dengan titik tengah, dengan catatan berhuruf kecil.
7. Laba Rugi periode yang masih berjalan: baris akhir "Surplus setelah beban operasional" atau "Kurang untuk menutup beban operasional" (dulu "Surplus setelah overhead" dan "Kurang untuk impas"; "impas" tak dijelaskan di layar). Periode yang sudah tutup tetap "Laba usaha" atau "Rugi usaha".
8. Kaki kertas Laporan yang dicetak atau disimpan sebagai PDF (L-98, P44): kiri nama usaha, periode, dan cakupan ("Nuara Service · Desember 2026 · Semua Cabang"); kanan "NUARA DASHBOARD" (dulu "DICETAK DENGAN FIXMASTER"). Bunyi kanan sama dengan atribusi nota dan struk; kata "Dicetak" sudah ada di kepala laporan.
9. Laba bersih di samping Prive (L-100, P47): di kartu Laba Rugi, tepat di bawah baris "Laba usaha", satu baris berpasangan berisi dua sel sebaris: "Laba bersih" dan "Prive". Laba bersih sama dengan Laba usaha (laba kotor dikurangi beban operasional); rumus tak berubah dan tak ada angka "sisa setelah prive". Prive = jumlah catatan pengeluaran kategori Prive dalam periode, angka yang sama dengan baris Prive di kartu "Pengeluaran per Kategori". Di bawahnya satu catatan: "Laba bersih sama dengan laba usaha. Prive adalah uang yang diambil pemilik dan tidak mengurangi laba." Contoh Desember 2026: laba kotor Rp 4.600.000, beban operasional Rp 3.000.000, Prive Rp 1.000.000 -> baris "Laba usaha Rp 1.600.000", lalu "Laba bersih Rp 1.600.000" dan "Prive Rp 1.000.000". Bila rugi, label sel pertama "Rugi bersih" (sejajar "Rugi usaha") dengan nominal bertanda minus. Pasangan hanya tampil pada periode yang sudah tutup DAN punya beban operasional tercatat, sama seperti baris "Laba usaha"; pada periode berjalan (baris akhir "Surplus setelah beban operasional") dan periode tanpa beban tercatat, pasangan tidak tampil dan Prive tetap terlihat di "Pengeluaran per Kategori". Tanpa catatan Prive, selnya "Rp 0". Kertas cetak Laporan memuat dua baris yang sama di tabel Laba Rugi, dengan catatan yang sama di bawah tabel. Kamus Istilah: entri Laba Usaha diawali "Juga disebut laba bersih."
10. Kartu "Laba per Merek" (L-105, P53), tepat di bawah "Laba per Kategori Perangkat", bentuk yang sama: kepala "Laba per Merek" dengan label "Diambil periode ini"; di bawahnya chip jenis perangkat (Semua, lalu satu chip per jenis perangkat yang punya unit diambil pada periode itu, tiap chip dengan jumlah unitnya; hanya satu jenis = tanpa chip); lalu satu blok per merek: "<merek> · <n> unit · omzet Rp <omzet>", laba di baris berikutnya dengan batang sebanding laba terbesar. Urut laba terbesar; baris "Tanpa merek" selalu terakhir. Sepuluh merek bernama teratas tampil, bila lebih ada tombol "Lihat semua (<N>)" (N = jumlah merek bernama) yang membuka sisanya dan berganti "Tampilkan 10 teratas". Baris "Tanpa merek" tidak ikut hitungan sepuluh. Contoh periode Desember 2026 (angka karangan untuk bentuk, bukan data Nuara): "Asus · 41 unit · omzet Rp 18.450.000" lalu "Rp 9.120.000", "Samsung · 38 unit · omzet Rp 14.200.000" lalu "Rp 7.010.000", "Lenovo · 17 unit · omzet Rp 7.900.000" lalu "Rp 3.560.000", "Tanpa merek · 6 unit · omzet Rp 2.100.000" lalu "Rp 1.050.000". Pada chip Semua, jumlah unit, omzet, dan laba semua baris sama dengan jumlah baris di "Laba per Kategori Perangkat"; pada satu jenis, sama dengan baris jenis itu. "Asus", "ASUS", dan " asus " satu baris, memakai ejaan yang paling sering diketik. Tiket Dibatalkan yang menahan DP atau modal ikut masuk omzet dan laba merek tiket itu tetapi tidak menambah unit (aturan kategori). Satu bunyi di bawah daftar pada chip Semua: "Jumlah semua merek sama dengan Laba per Kategori Perangkat." Kertas cetak Laporan tidak memuat kartu ini (tidak diminta).
11. Kartu "Laba mungkin lebih tinggi dari kenyataan" (L-106, P53, P54): di tab Ringkasan, tepat di bawah kartu Laba Rugi & Break-even, dan hanya bila periode punya baris barang bermodal Rp 0 pada tiket Diambil atau penjualan kasir; tanpa itu kartu tidak ada sama sekali (tidak ada pesan kosong). Kepala kartu: ikon segitiga redup dan judul "Laba mungkin lebih tinggi dari kenyataan". Satu kalimat hitungan: "5 tiket dan 3 penjualan memakai barang bermodal Rp 0.", atau "5 tiket memakai barang bermodal Rp 0." bila tak ada penjualan, atau "3 penjualan memakai barang bermodal Rp 0." bila tak ada tiket. Di bawahnya satu baris per barang, urut yang paling sering terkena, lima teratas: nama barang, hitungan dengan huruf mono di kanan ("3 tiket · 2 penjualan"; bagian yang nol tidak ditulis). Barang stok yang modalnya masih Rp 0 berupa tautan bertanda panah kecil: "Kabel flexi A12 · 3 tiket · 2 penjualan", diketuk membuka Kasir & Stok dengan saringan Modal belum diisi (F-09 butir 6). Barang yang modalnya sudah diisi sesudahnya tampil tanpa tautan dengan keterangan redup "modal sudah diisi" ("Charger 65W · modal sudah diisi · 1 penjualan"), dan pembelian luar dengan "pembelian luar" ("LCD luar · pembelian luar · 2 tiket"). Lebih dari lima barang: tombol "Lihat semua (N)", terbuka menjadi "Tampilkan 5 teratas". Catatan kaki kartu: "Perlu dicek: barang gratis juga bermodal Rp 0." Di layar sempit, hitungan turun ke baris kedua di bawah nama bila tak muat di sebelahnya; di layar sentuh tiap baris setinggi 44px. Kartu menunggu semua data Laporan selesai dimuat; bila ada kueri yang gagal, halaman menampilkan "Data gagal dimuat" dan kartu tidak tampil. Angka laba di kartu lain tidak berubah.
12. Kartu "Kerusakan terbanyak" (L-107, P53, P55): di tab Servis, tepat di bawah kartu Laba per Merek. Kepala kartu: ikon kunci pas redup, judul "Kerusakan terbanyak", keterangan di kanan "Tiket masuk periode ini". Di bawahnya chip jenis perangkat ("Semua 70", "HP 48", ...) yang jumlahnya tiket masuk periode tanpa klaim garansi; chip hanya muncul bila ada dua jenis perangkat atau lebih. Satu baris per jenis kerusakan, urut jumlah tiket terbanyak (jumlah sama menurut nama): nama jenis, di sebelahnya keterangan redup "· rata-rata Rp 480.000 · median 2 hari · dari 17 selesai", di kanan jumlah dengan huruf mono ("22 tiket"), lalu batang sepanjang jumlah itu. Median satu desimal bila perlu ("2,5 hari"). Jenis yang belum punya tiket Selesai atau Lunas menulis "belum ada yang selesai" sebagai ganti ketiga angka. Di layar sempit keterangan hanya patah di batas bagian, tidak di antara "Rp" dan nominalnya. Lebih dari sepuluh jenis: tombol "Lihat semua (N)", terbuka menjadi "Tampilkan 10 teratas". Di bawah daftar: "Terisi 61 dari 70 tiket. Tiket dengan dua jenis dihitung di keduanya. Batal ikut jumlah, tidak ikut rata-rata dan median. Klaim garansi tidak dihitung." Kosong (tak ada tiket berjenis pada periode atau jenis perangkat itu): "Belum ada tiket dengan jenis kerusakan pada periode ini."; bila ada tiket masuk, di bawahnya tetap "Terisi 0 dari 4 tiket." Kartu menunggu semua data Laporan selesai dimuat (kepala kartu dengan keadaan memuat); tanpa media query.
**Alur alternatif / gagal:**
- Bulan tanpa data -> "Belum ada data untuk <bulan>."
- "Laba per Merek" tanpa unit diambil pada periode atau jenis yang dipilih -> "Belum ada unit diambil" (sama dengan kartu kategori). Server menolak non-Pemilik: "Laba per merek hanya untuk Pemilik." Bila pemanggilan ke server gagal, hanya kartu ini yang menampilkan "Data gagal dimuat" dengan tombol coba lagi (pola `LoadState` yang sudah ada, memakai kueri kartu sendiri, tidak ikut `reportLoad` bersama); kartu lain di Laporan tetap tampil.
- Admin/Teknisi membuka -> S-21 "Halaman ini khusus Pemilik." Server juga menolak laba per kategori bagi selain Pemilik: "Laba per kategori hanya untuk Pemilik."; piutang dan belanja pelanggan bagi Teknisi: "Hanya Admin atau Pemilik." (L-83, P31.1).
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-13 Beranda ringkasan
**Layar:** S-03
**Pemicu:** Login atau menu Beranda.
**Alur utama:**
1. Isi sesuai peran (PRD F-13.1-F-13.3); setiap kartu "perlu tindakan" membuka S-04 dengan filter terkait. Teknisi melihat "Meja saya" dan kartu hitungan tanpa Rupiah (F-13.3, P34.1).
   Papan "Performa Teknisi · bulan ini" menghitung unit DIAMBIL dalam periode, sama dengan Laporan (P30.1, L-83): baris "<n> diambil" (Admin dan Pemilik juga melihat nilai servisnya); kosong: "Belum ada data" + "Performa muncul setelah unit yang dikerjakan teknisi diambil pelanggan." Laba servis di panel kas hanya untuk Pemilik.
2. Angka berubah sendiri lewat sinyal realtime.

**Alur alternatif / gagal:**
- Koneksi putus -> angka terakhir tetap + pita "Tidak ada koneksi".
- Sesi habis -> ke S-01.

### F-14 Data pelanggan + riwayat
**Layar:** S-10, S-11
**Pemicu:** Menu Pelanggan atau nama pelanggan di S-06.
**Alur utama:**
1. Cari nama/WA di S-10 -> S-11 menampilkan nama, WA, riwayat tiket.
2. Pemilik menghapus pelanggan dari daftar (konfirmasi); nama dan nomor yang sudah disalin ke tiket lama tetap tampil (P18.29). Fitur Samarkan tidak dibuat.

**Alur alternatif / gagal:**
- Pencarian kosong -> "Tidak ada pelanggan dengan nama atau nomor itu."
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-15 Klaim garansi
**Layar:** S-06, S-05
**Pemicu:** Tombol "Klaim garansi" di S-06 tiket Diambil.
**Alur utama:**
1. Pilih garansi jasa atau sparepart -> S-05 terisi data pelanggan dan perangkat dari tiket lama, biaya awal Rp0 dan estimasi Rp0 yang langsung Disetujui, tautan ke tiket lama.
2. Simpan -> tiket baru NS- berikutnya, alur F-01 seterusnya.

**Alur alternatif / gagal:**
- Garansi berakhir -> tombol tidak tersedia, teks "Garansi <jenis> berakhir <tanggal>." Teks itu tampil di bilah aksi S-06 di tempat tombol "Klaim Garansi" (L-81, P18.30): untuk tiket Lunas yang bukan klaim dan tanpa klaim berjalan, bagi Admin dan Pemilik; <jenis> = jasa atau sparepart (termasuk garansi per part) yang berakhir paling akhir, <tanggal> = tanggal berakhirnya. Tiket tanpa garansi sama sekali tidak menampilkan teks.
- Koneksi putus / sesi habis -> sama dengan F-01.

### F-16 Pengaturan template
**Layar:** S-19
**Pemicu:** Pemilik membuka menu Pengaturan.
**Alur utama:**
1. Bagian: Template (keluhan, kelengkapan, pesan WA, S&K, teks pemberitahuan privasi), Tracking & ulasan (link ulasan Google), Cetak (58/80 mm), Kas (akun kas + saldo awal), Garansi awal, Absensi (titik lokasi lewat tombol "Pakai lokasi saya sekarang", toleransi terlambat).
2. Simpan per bagian -> "Pengaturan disimpan." (di aplikasi tiap kartu memakai teks sendiri, mis. "Template dan link ulasan disimpan", "Toleransi terlambat disimpan").
3. Keluhan dikelola per jenis perangkat: pilih jenis, lalu tambah atau hapus pilihan cepatnya. Jenis bawaan Laptop/PC, HP, dan Elektronik rumah tangga berisi 16 keluhan awal dari nota landing page; jenis tanpa daftar sendiri memakai daftar umum (P18.35). Toleransi terlambat kosong = 0 menit, dan teks pemberitahuan privasi kosong = tidak ditampilkan.
4. Kartu "Merek wajib" (Pengaturan > Operasional, di bawah Kategori Perangkat): satu saklar per jenis perangkat yang terdaftar; petunjuk "Jenis perangkat yang mewajibkan merek saat tiket baru dibuat." Nilai awal bila belum pernah diubah: Laptop/PC dan HP/Tablet menyala, jenis lain mati. Perubahan tersimpan saat saklar digeser dan langsung dipakai form tiket di semua perangkat (L-99).

**Alur alternatif / gagal:**
- Link ulasan bukan https -> "Link ulasan harus diawali https://."; format rusak, bersepasi, atau berisi kredensial -> "Link ulasan tidak valid. Tempel alamat lengkap tanpa spasi."; lebih dari 300 karakter -> "Link ulasan terlalu panjang (maksimal 300 karakter)." Tidak ada yang tersimpan sampai link benar.
- Toleransi terlambat bukan bilangan bulat 0 sampai 120 -> "Toleransi harus bilangan bulat 0 sampai 120 menit."
- Saldo awal diubah setelah akun kas punya mutasi -> "Saldo awal tidak bisa diubah. Pakai Koreksi saldo di Kas."
- Izin lokasi ditolak saat set titik -> "Izinkan akses lokasi untuk menyimpan titik workshop."
- Koneksi putus / sesi habis -> sama dengan F-02.

### F-17 Jual barang langsung
**Layar:** S-14, S-09
**Pemicu:** Menu Jual barang.
**Alur utama:**
1. Cari barang, isi jumlah (bisa beberapa barang), diskon opsional, pembeli opsional yang dipilih dari pelanggan terdaftar (P33.5).
2. Bayar dengan satu atau beberapa akun kas -> nota JL-xxxx (penjualan lama tetap INV-xxxx, P33.4), stok berkurang.
3. Tawarkan cetak nota (S-09) atau kirim via WA (jika pembeli yang dipilih punya nomor WA).

4. Teks Kasir (L-95, P41): panel total keranjang berlabel "Belum dibayar" selama belum dibayar dan "Lunas" sesudah dibayar (dulu "Live"); kartu barang menulis stok lalu batas minimumnya, mis. "3 · batas min 2" (dulu "3 · min 2").

**Alur alternatif / gagal:**
- Jumlah > stok -> "Stok <nama> tinggal <n>."
- Salah jual -> "Batalkan penjualan" + alasan; stok dan saldo kembali.
- Koneksi putus / sesi habis -> sama dengan F-02.

## 4. State Layar
| Layar | Kosong | Loading | Error | Sukses |
|---|---|---|---|---|
| S-01 | Tidak berlaku | Tombol "Masuk" berputar | Pesan di atas form (F-08) | Ke beranda per peran |
| S-02 | Tidak berlaku | Tombol berputar | "Password minimal 8 karakter." / "Password lama salah." | "Password diganti." -> S-03 |
| S-03 | "Belum ada yang perlu ditindaklanjuti." | Kerangka kartu | Pita error + Coba lagi | Kartu berisi angka |
| S-04 | "Belum ada tiket. Terima unit pertama." + Buat tiket (Teknisi: "Belum ada tiket yang ditugaskan.") | Kerangka baris | Pita error + Coba lagi | Daftar + filter |
| S-05 | Tidak berlaku | Tombol "Simpan tiket" berputar | Pesan per kolom / pesan koneksi | -> S-06 + "Tiket NS-xxxxx dibuat." |
| S-06 | Riwayat: "Belum ada catatan." | Kerangka | "Tiket tidak ditemukan." | Detail + aksi per peran |
| S-07 | Tidak berlaku | Kerangka nota | Pesan link tidak aktif + chat WA | Nota tracking |
| S-08 | Tidak berlaku | "Menyiapkan tanda terima..." | "Tidak ada koneksi. Coba lagi." | Dialog cetak terbuka |
| S-09 | Tidak berlaku | "Menyiapkan nota..." | "Tidak ada koneksi. Coba lagi." | Dialog cetak terbuka |
| S-10 | "Belum ada pelanggan. Pelanggan tercatat otomatis saat tiket dibuat." | Kerangka baris | Pita error + Coba lagi | Daftar |
| S-11 | Riwayat: "Belum ada tiket." | Kerangka | "Pelanggan tidak ditemukan." | Detail |
| S-12 | "Belum ada sparepart. Tambah barang pertama." + Tambah barang | Kerangka baris | Pita error + Coba lagi | Daftar + label stok menipis |
| S-13 | Riwayat: "Belum ada mutasi." | Kerangka | "Barang tidak ditemukan." | Detail + riwayat |
| S-14 | "Belum ada penjualan hari ini." + Jual barang | Kerangka | Pita error + Coba lagi | Nota JL-xxxx dibuat |
| S-15 | "Belum ada mutasi kas hari ini." | Kerangka | Pita error + Coba lagi | Mutasi + saldo |
| S-16 | "Belum ada absensi bulan ini." | Tombol absen berputar | Pesan absen (F-10) | "Masuk <jam>, <status lokasi>" |
| S-17 | "Belum ada data untuk <bulan>." | Kerangka angka | Pita error + Coba lagi | Laporan |
| S-18 | Tidak berlaku (minimal akun Pemilik) | Kerangka baris | Pita error + Coba lagi | Daftar staf |
| S-19 | Tidak berlaku (data awal terisi) | Kerangka form | Pesan per kolom | "Pengaturan disimpan." |
| S-20 | (layar tidak dibuat, P18.22) | - | - | - |
| S-21 | Tidak berlaku | Tidak berlaku | "Halaman tidak ditemukan." / "Halaman ini khusus <peran>." + tombol ke Beranda | Tidak berlaku |

## 5. Aturan Lintas Layar
- Redirect setelah login: ke S-03 sesuai peran; sebelum F-13 selesai, Admin/Pemilik ke S-04 dan Teknisi ke S-04 dengan filter "Tiket saya". Jika `must_change_password`, selalu ke S-02 dulu.
- Akses tanpa izin: belum login -> S-01 lalu kembali ke halaman tujuan; peran tak berizin -> S-21 "Halaman ini khusus <peran>." + tombol ke Beranda.
- Sesi habis di layar staf: ke S-01 dengan pesan "Sesi berakhir. Masuk lagi untuk melanjutkan.", lalu kembali ke halaman tujuan. Akun yang dinonaktifkan: permintaan berikutnya ditolak dan diarahkan ke S-01 dengan pesan "Akun ini sudah dinonaktifkan. Hubungi Pemilik."
- Halaman tidak ditemukan (404): S-21 "Halaman tidak ditemukan." + tombol ke Beranda (host lacak.: pesan link tidak aktif F-04.7).
- Koneksi putus: pita "Tidak ada koneksi" di atas layar staf; isian form tidak hilang; tombol simpan menampilkan Coba lagi.
- Realtime: S-03, S-04, S-06 mengambil ulang data saat menerima sinyal; pemuatan ulang digabung (layar staf paling sering sekali per 2 detik); S-07 tidak berubah sendiri (P18.12); layar lain dimuat ulang saat dibuka.
- Kejadian untuk kartu "perlu tindakan" di Beranda (pengganti notifikasi, P18.22; tanpa lonceng dan tanpa push). Teks kartu final ditulis saat IPD L-72 dikerjakan:
  - Tiket ditugaskan -> Teknisi tersebut: "Tiket NS-0012 ditugaskan."
  - Estimasi diisi -> semua Admin + Pemilik: "Estimasi NS-0012 siap dikonfirmasi ke pelanggan."
  - Estimasi ditolak oleh Teknisi -> semua Admin + Pemilik: "Estimasi NS-0012 ditolak pelanggan. Batalkan tiket dan isi biaya cek."
  - Tiket Selesai -> semua Admin + Pemilik: "NS-0012 selesai. Kabari pelanggan."
  - Diserahkan dengan sisa tagihan (L-74b, P23.4, P24.1) -> kartu S-03 Pemilik "unit diserahkan, belum lunas" (hitungan, dengan umur tertua; berbentuk hitungan seperti kartu lain, bukan per tiket). Hilang sendiri saat tiketnya Lunas, tanpa tombol "sudah dilihat". Membuka S-04 dengan saringan "Diserahkan, belum lunas" (chip yang bisa dilepas); alasannya ada di Log tiket. Tidak ada antre izin dan tidak ada kartu untuk tiket Dibatalkan.
- Nada teks: dashboard netral tanpa sapaan (tanpa "kamu", "Anda", "-mu"); hanya S-07 yang menyapa "kamu".
- Pesan galat server warisan FixMaster dinetralkan di aplikasi sebelum tampil (L-83): "Outlet di luar penugasan Anda" -> "Cabang ini di luar penugasan akun ini."; "Langganan tidak aktif" -> "Toko sedang tidak aktif. Hubungi Pemilik."; batas paket lama -> "Batas jumlah cabang tercapai (<n>).", "Batas jumlah akun kas tercapai (<n>).", "Batas jumlah pengguna tercapai (<n>)."; penolakan peran tanpa pesan khusus -> "Ditolak: tindakan ini memerlukan peran owner/admin." (istilah peran mengikuti selisih yang belum diputuskan, bukan diubah di L-83). Gagal terhubung saat masuk -> "Gagal terhubung. Periksa koneksi internet."
- Pesan WA ke pelanggan (dikirim staf lewat wa.me): Diterima (nomor tiket + link tracking), Selesai (siap diambil), Diambil (permintaan ulasan + link ulasan). Teks dari Pengaturan (F-16).
