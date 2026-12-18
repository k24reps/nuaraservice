# PRD (Product Requirements Document) - Nuara Dashboard

> Versi: 0.13 | Diperbarui: 2026-12-18 | Status: Draft

> [!note] Sejak 2026-11-21 (wawancara P13)
> Dasar kode Nuara Dashboard adalah salinan FixMaster (TRD 1). Dokumen ini tetap acuan fitur dan istilah. Perilaku aplikasi yang berbeda dari PRD dicatat di IPD bagian "Daftar Selisih" dan diputuskan Pemilik per butir; sampai diputuskan, aplikasi berperilaku seperti FixMaster.

> [!note] Keputusan selisih 2026-11-26 (P18)
> 36 selisih antara PRD dan perilaku FixMaster sudah diputuskan Pemilik (IPD, Daftar Selisih; log wawancara P18). Kriteria yang berubah ditandai (P18.n); kriteria tanpa tanda tetap seperti semula. Langkah kerjanya ada di IPD Fase C (L-70 s.d. L-82; perbaikan hasil audit 2026-12-02 di L-83, log P31).

## 1. Ringkasan
Nuara Dashboard adalah aplikasi web internal Nuara Service (workshop servis laptop/PC, HP, dan elektronik rumah tangga di belakang kampus UNJANI Cimahi) yang menggantikan FixMaster. Dipakai Pemilik, Admin konter, dan Teknisi untuk mencatat tiket servis, estimasi, pembayaran, stok sparepart, absensi, dan laporan. Pelanggan tidak punya akun; mereka menerima link tracking pribadi berbrand Nuara lewat WhatsApp. Urutan nilai: (1) tracking berbrand Nuara, (2) semua urusan workshop di satu tempat, (3) angka usaha yang jelas, (4) tidak ada biaya langganan bulanan.

## 2. Masalah
- Masalah: Nuara membayar langganan FixMaster setiap bulan untuk tiket, tracking, kabar WA, cetak tanda terima, absensi, stok, dan laporan.
- Dialami oleh: Pemilik (biaya dan laporan), Admin konter (penerimaan unit, kasir), Teknisi (update servis), pelanggan (status servis).
- Cara mereka mengatasinya sekarang: FixMaster. Tiket lama tidak dipindah; tiket aktif diselesaikan di FixMaster sampai habis.

## 3. Tujuan & Metrik Sukses
Rilis = semua fitur P0 dan P1 selesai; Nuara pindah dari FixMaster setelah itu (P0/P1 hanya urutan kerja).

| Tujuan | Metrik | Target |
|---|---|---|
| Semua tiket tercatat di Nuara Dashboard | % tiket baru yang dibuat di dashboard; cara ukur: tiap Senin Pemilik mengecek bahwa FixMaster tidak menerima tiket baru dan jumlah unit masuk menurut catatan Pemilik sama dengan jumlah tiket di dashboard | 100% dalam 1 minggu sejak dashboard mulai dipakai |
| Berhenti langganan FixMaster | Biaya langganan FixMaster per bulan | Rp0, paling lambat 1 bulan setelah rilis |
| Penerimaan unit cepat di konter | Waktu dari pelanggan datang sampai tiket tersimpan | <= 2 menit per tiket |
| Pelanggan langsung dapat link tracking | % tiket dengan tombol kirim link ditekan (tercatat di `wa_messages`, F-05.4); pengiriman sebenarnya di WhatsApp tidak bisa diverifikasi aplikasi | 100%, sesaat setelah unit diterima |

## 4. Pengguna & Peran
<!-- Daftar peran ini dipakai sama persis di kolom Akses AFD bagian 1 dan kolom BSD bagian 5. -->
| Peran | Deskripsi | Kebutuhan utama |
|---|---|---|
| Pemilik | Pemilik workshop; semua izin, satu-satunya yang mengelola akun staf, Pengaturan, laporan bulanan, modal/profit (laba per kategori juga ditolak server bagi Admin dan Teknisi, P31.1) | Melihat kondisi usaha dan mengendalikan uang |
| Admin | Admin konter: menerima unit, kasir, stok, kas harian | Buat tiket cepat, catat bayar, kabari pelanggan |
| Teknisi | Mengerjakan servis; melihat semua tiket (tanpa nomor WA pelanggan), mengubah hanya tiket yang ditugaskan kepadanya. Menu: Beranda, Tiket, Absensi, Tugas (hanya tugas miliknya) (P18.20, P18.24) | Antrean kerja jelas, update tahap dari HP |
| Publik | Pelanggan atau siapa pun tanpa login | Membuka halaman tracking lewat link pribadi |

Jumlah akun: 4-6 (termasuk Pemilik). Staf diundang Pemilik lewat email lalu mendaftar sendiri lewat undangan itu dan masuk dengan email dan password (P18.6).

**Istilah domain** (ditulis sama persis di UI, kode, dan database):
| Istilah | Arti | Nama di kode/tabel |
|---|---|---|
| Tiket servis | Satu perangkat yang diterima untuk diservis | `tickets` |
| Nomor tiket | NS-0001, urut terus tanpa reset (empat digit; digit bertambah bila lewat 9.999) (P18.13) | `tickets.number` |
| Tiket Express | Tiket pelanggan yang menunggu di tempat; persetujuan lisan, langsung Pengerjaan | `tickets.is_express` |
| Pelanggan | Pemilik perangkat; satu nomor WA = satu pelanggan | `customers` |
| Tahap | Posisi tiket di alur servis (BSD bagian 4) | `tickets.stage` |
| Riwayat tiket | Perubahan tahap dan catatan internal | `ticket_events` |
| Estimasi | Hasil diagnosa, estimasi biaya, perkiraan lama pengerjaan | `tickets.estimate_*` |
| Biaya final | Angka yang ditagih, diisi saat Selesai | `tickets.final_amount` |
| Biaya cek | Biaya saat tiket Dibatalkan, boleh Rp0 | `tickets.check_fee` |
| Garansi jasa / garansi sparepart | Jumlah hari garansi per tiket | `tickets.service_warranty_days`, `tickets.part_warranty_days` |
| Klaim garansi | Tiket baru yang terhubung ke tiket lama | `tickets.warranty_claim_of_id` |
| Link tracking | Link publik berkode acak | `tickets.tracking_code` |
| Akun kas | Metode bayar sekaligus tempat uang (mis. tunai, rekening, QRIS) | `cash_accounts` |
| Pembayaran | DP, pelunasan, pengembalian kelebihan bayar, pembayaran penjualan | `payments` |
| Mutasi kas | Setiap uang masuk/keluar per akun kas | `cash_entries` |
| Pengeluaran | Uang keluar operasional | `expenses` |
| Pindah saldo | Uang pindah antar akun kas | `cash_transfers` |
| Sparepart | Barang stok (termasuk aksesoris yang dijual) | `parts` |
| Mutasi stok | Barang masuk, dipakai, dikembalikan, dijual, dikoreksi | `stock_movements` |
| Beli dadakan | Part dibeli khusus untuk satu tiket, tidak masuk stok | `ticket_extra_costs` |
| Penjualan langsung | Jual barang tanpa tiket, nota JL-0001 (P18.36) | `sales` |
| Absensi | Jam masuk/pulang staf | `attendances` |
| Pengaturan | Template dan nilai bawaan milik Pemilik | `settings` |
| Staf (akun) | Akun login Pemilik, Admin, atau Teknisi; dinonaktifkan, tidak dihapus | `profiles` |
| Dikembalikan | Tahap akhir tiket Dibatalkan: unit diserahkan kembali tanpa perbaikan | `tickets.stage = dikembalikan` |
| Kelebihan bayar | Dibayar lebih dari tagihan; wajib dikembalikan | `payments.kind = refund` |
| Koreksi saldo | Penyesuaian saldo akun kas oleh Pemilik, wajib alasan | `cash_entries.entry_type = adjustment` |
| Biaya barang | Modal sparepart terpakai di tiket (yang tidak dikembalikan ke stok) + beli dadakan + modal barang terjual langsung | dihitung di laporan |

## 5. Fitur MVP
Prioritas: P0 = wajib rilis, P1 = sebaiknya ada, P2 = jika sempat. Karena rilis menunggu semua P0 + P1, prioritas di sini = urutan kerja.

| ID | Fitur | Prioritas | User story |
|---|---|---|---|
| F-01 | Terima unit + buat tiket | P0 | Sebagai Admin, saya ingin mencatat unit masuk dalam <= 2 menit, agar pelanggan tidak menunggu |
| F-02 | Tahap + tugaskan teknisi | P0 | Sebagai Teknisi, saya ingin mengubah tahap tiket saya, agar semua orang dan pelanggan tahu progresnya |
| F-03 | Estimasi + persetujuan | P0 | Sebagai Teknisi, saya ingin mengisi estimasi dan baru mengerjakan setelah disetujui, agar janji "biaya disepakati sebelum dikerjakan" terjaga |
| F-04 | Halaman tracking pelanggan | P0 | Sebagai pelanggan, saya ingin membuka link untuk melihat tahap servis, agar tidak perlu bertanya di WA |
| F-05 | Kabar status ke WA | P0 | Sebagai Admin, saya ingin mengirim pesan WA siap kirim, agar pelanggan dapat link dan kabar tanpa mengetik ulang |
| F-06 | Cetak tanda terima | P1 | Sebagai Admin, saya ingin mencetak tanda terima thermal, agar pelanggan pegang bukti titip |
| F-07 | Catat pembayaran | P1 | Sebagai Admin, saya ingin mencatat DP dan pelunasan per akun kas, agar kas dan piutang tepat |
| F-08 | Kelola akun staf | P1 | Sebagai Pemilik, saya ingin menambah, mengubah, dan menonaktifkan akun staf, agar akses sesuai orangnya |
| F-09 | Stok sparepart | P1 | Sebagai Admin, saya ingin stok berkurang otomatis saat dipakai, agar stok dan modal akurat |
| F-10 | Absensi staf | P1 | Sebagai staf, saya ingin absen dengan satu tombol di workshop, agar kehadiran tercatat |
| F-11 | Catat pengeluaran | P1 | Sebagai Admin, saya ingin mencatat pengeluaran dan pindah saldo, agar saldo tiap akun kas akurat |
| F-12 | Laporan keuangan bulanan | P1 | Sebagai Pemilik, saya ingin melihat omzet, modal, pengeluaran, dan profit per bulan, agar tahu kondisi usaha |
| F-13 | Beranda ringkasan | P1 | Sebagai staf, saya ingin melihat hal yang perlu ditindaklanjuti di satu layar, agar tidak ada yang terlewat |
| F-14 | Data pelanggan + riwayat | P1 | Sebagai Admin, saya ingin melihat riwayat servis pelanggan, agar pelayanan konsisten |
| F-15 | Klaim garansi | P1 | Sebagai Admin, saya ingin membuat klaim dari tiket lama, agar garansi tercatat dan terhubung |
| F-16 | Pengaturan template | P1 | Sebagai Pemilik, saya ingin mengubah template dan nilai bawaan, agar aplikasi mengikuti aturan workshop |
| F-17 | Jual barang langsung | P1 | Sebagai Admin, saya ingin menjual aksesoris/sparepart tanpa tiket, agar penjualan dan stok tercatat |

### Kriteria Penerimaan
**F-01 Terima unit + buat tiket**
- F-01.1 Admin/Pemilik membuat tiket dengan kolom wajib: nama pelanggan, nomor WA, jenis perangkat (Laptop/PC, HP, Elektronik rumah tangga), merek + tipe, minimal satu keluhan (pilihan template atau keluhan lain). Teknisi tidak bisa membuat tiket.
- F-01.2 Kolom tambahan: kelengkapan (centang dari template), kondisi fisik, password/pola kunci, uang muka (DP + akun kas), pemilih jenis tiket Biasa atau Express (P18.15), IMEI atau nomor seri (P18.14). Tidak ada kolom alamat pelanggan, foto, atau perkiraan selesai.
- F-01.3 Nomor WA diterima sebagai 08xx (10-13 digit), 628xx (11-14 digit), atau +628xx; spasi, titik, tanda hubung, dan kurung diabaikan. Disimpan seragam sebagai 628 diikuti 8-11 digit. Format lain ditolak dengan pesan di bawah kolom (teks di AFD F-01). Pelanggan terdaftar yang nomornya tersimpan 08xx ikut diseragamkan saat tiket disimpan (P25.2).
- F-01.4 Saat nama atau nomor WA diketik, daftar saran menampilkan pelanggan terdaftar yang cocok (judul "Pelanggan terdaftar, klik untuk pakai:"); memilih satu mengisi nama dan nomor (teks di AFD F-01). Nomor WA yang sama dengan pelanggan lama selalu tertaut ke pelanggan itu saat tiket disimpan, memilih saran atau tidak: satu nomor WA = satu pelanggan. Nama yang diketik di tiket baru tidak mengganti nama di kartu pelanggan lama; nama kartu diubah lewat ubah tiket (P33.3).
- F-01.5 Nomor tiket dibuat otomatis NS-0001, NS-0002, dst. (empat digit; digit bertambah bila lewat 9.999, P18.13) tanpa reset dan tanpa lompatan; setiap tiket mendapat kode tracking acak 10 karakter.
- F-01.6 DP dicatat sebagai pembayaran pertama (BSD `payments`) ke akun kas yang dipilih.
- F-01.7 Tiket Express: admin mengisi estimasi saat buat tiket; persetujuan lisan tercatat otomatis; tiket langsung ke tahap Pengerjaan setelah Diterima. Express dipilih lewat pemilih jenis tiket, bukan kotak centang (P18.15), dan jenisnya tidak bisa diubah sesudah tiket dibuat (P20.2). Saklar "bayar dan serahkan sekaligus" saat Selesai hanya ada di tiket Express (P20.1).
- F-01.8 Setelah tersimpan, halaman detail tiket terbuka dengan tombol kirim link tracking (F-05).
- F-01.9 Admin & Pemilik bisa mengubah data tiket, termasuk nama dan nomor WA pelanggan (aturan nomor sama dengan F-01.3; nomor yang sudah dipakai pelanggan lain ditolak); tiket yang sudah memegang uang, sparepart, atau klaim garansi tidak bisa dihapus, hanya Dibatalkan (F-02.6); tiket bersih boleh dihapus permanen oleh Pemilik dan tercatat di Log Aktivitas (P18.17).
- F-01.10 Daftar keluhan bawaan diambil dari nota landing page (index.html) per jenis perangkat.
- F-01.11 Kasus gagal: koneksi putus saat simpan -> pesan koneksi dengan tombol Coba lagi (teks di AFD F-01); isian tidak hilang; tidak terbentuk tiket ganda saat Coba lagi (satu penanda per form; server menolak penanda kembar, migrasi 0112).
- F-01.12 Isian form buat tiket tidak hilang saat sesi habis: draf tersimpan sementara di browser (kecuali password/pola unit) dan dipulihkan setelah muat ulang atau masuk kembali; draf bertahan paling lama 24 jam, lalu hilang sendiri (P25.1), dan dihapus setelah tiket tersimpan.
- F-01.13 Merek dicatat di isian sendiri, terpisah dari model atau tipe (L-99, P45); "merek + tipe" di F-01.1 menjadi dua isian. Merek wajib untuk jenis perangkat Laptop/PC dan HP/Tablet dan opsional untuk Printer dan Elektronik; yang wajib ditandai per jenis perangkat di Pengaturan, bukan dikunci pada nama jenisnya. Jenis kerusakan dipilih dari daftar per jenis perangkat saat unit diterima, supaya servis bisa dikelompokkan; keluhan teks bebas (F-01.1) tetap ada. Aturan wajib hanya untuk tiket baru; tiket lama boleh kosong sampai penyesuaian data lama (L-104). Bentuk pilihan jenis kerusakan, daftar awal, dan apakah jenis kerusakan wajib ditetapkan Pemilik di awal L-99; teksnya di AFD F-01.

**F-02 Tahap + tugaskan teknisi**
- F-02.1 Tahap: Diterima -> Diagnosa (boleh dilewati) -> Konfirmasi biaya -> Tunggu part (boleh dilewati) -> Pengerjaan -> Selesai -> Diambil. Dibatalkan bisa dari tahap Diterima sampai Selesai, lalu dilanjutkan ke Dikembalikan (F-02.10). Transisi lengkap di BSD bagian 4. Di aplikasi, Lunas adalah status sendiri (dari pelunasan) dan Diambil adalah penanda terpisah, bukan tahap; Dikembalikan adalah nama penanda untuk tiket Dibatalkan yang unitnya sudah diserahkan (P18.4).
- F-02.2 Admin & Pemilik menugaskan atau memindah teknisi kapan saja sebelum Diambil.
- F-02.3 Teknisi melihat semua tiket, tetapi tombol ubah hanya tampil di tiket yang ditugaskan kepadanya; server menolak perubahan tiket orang lain. Tiket yang belum ditugaskan juga hanya dibaca sampai Admin atau Pemilik menugaskannya (P19.1). "Ubah" bagi Teknisi membuka formulir terbatas tanpa nama dan nomor WA pelanggan dan tanpa pilihan teknisi.
- F-02.4 Admin & Pemilik bisa memundurkan tahap satu langkah (ke tahap sebelumnya di riwayat) dari Diagnosa, Konfirmasi biaya, Tunggu part, Pengerjaan, atau Selesai; alasan wajib; tercatat nama + waktu + alasan di riwayat internal. Teknisi tidak bisa memundurkan tahap (P21.3). Mundur sampai Konfirmasi biaya atau sebelumnya pada tiket Biasa menghapus keputusan estimasi sehingga pelanggan menyetujui lagi; tiket Express tidak kehilangan persetujuan lisannya (P21.1, P21.2). Diambil, Dibatalkan, dan Dikembalikan bersifat final: tidak bisa dimundurkan dan meminta konfirmasi sebelum ditekan.
- F-02.5 Catatan teknisi selalu internal (tidak tampil di tracking), tercatat di riwayat tiket.
- F-02.6 Dibatalkan hanya oleh Admin/Pemilik dari tahap Diterima sampai Selesai; wajib alasan dan biaya cek (boleh Rp0). Kelebihan bayar (mis. DP lebih besar dari biaya cek) dikembalikan lewat F-07.7.
- F-02.7 Saat Selesai, garansi jasa dan garansi sparepart (jumlah hari) wajib terisi; nilai awal dari Pengaturan, boleh 0 ("Tanpa garansi"). Bila semuanya 0, dialog Selesai menampilkan peringatan di dalamnya dan tombolnya menjadi "Simpan tanpa garansi"; tidak ada popup konfirmasi kedua (P56.5, L-108).
- F-02.8 Setelah tahap berubah: notifikasi status (teks di AFD F-02); untuk Konfirmasi biaya (bukan Express), Selesai, Diambil, dan Dibatalkan, Admin/Pemilik langsung melihat dialog WhatsApp dengan template tahap itu terpilih (F-05.7, P32.4). Tunggu part tidak lagi menawarkan WA karena halaman lacak sudah menampilkan tahapnya; templatenya tetap bisa dikirim dari tombol WhatsApp manual (P56.4, L-108).
- F-02.9 Kasus gagal: perubahan tahap yang tidak diizinkan (melompat, tiket orang lain, syarat belum terpenuhi) ditolak dengan pesan yang menyebut syaratnya.
- F-02.10 Tiket Dibatalkan menjadi Dikembalikan saat unit diserahkan kembali ke pelanggan, oleh Admin/Pemilik. Tombolnya "Tandai dikembalikan" dan tiket tampil di kartu Beranda "Dibatalkan, belum dikembalikan" yang terpisah dari tiket selesai; tidak ada penguncian khusus bagi tiket Dibatalkan (P18.4). Nama Dikembalikan dipakai di semua tempat staf (penanda, notifikasi, riwayat); strip "Menunggu Diambil" di daftar Servis hanya menghitung tiket Selesai dan Lunas (P22.1, P22.2). Sparepart yang belum dikembalikan ke stok tetap dihitung sebagai biaya (F-12.2).
- F-02.11 Tiket Dibatalkan menampilkan alasan batal di daftar Servis tanpa membuka detail: slot Penanganan baris itu diganti baris "Alasan batal" berisi catatan batal apa adanya (P32.7). Detail tiket tidak punya blok khusus alasan batal; alasan tetap terbaca di riwayat tahap. Alasan tidak tampil di halaman tracking (F-04.8).
- F-02.12 Ringkasan di atas daftar Servis: Semua Tiket, Dikerjakan, Siap Diambil, dan Selesai (hitungan; Selesai mencakup Lunas, satu nama di semua lebar layar, L-95/P41) tampil untuk semua peran; kartu "Nilai Tiket Lunas" (Rupiah, jumlah biaya final tiket Lunas) hanya untuk Admin dan Pemilik (P34.2).

**F-03 Estimasi + persetujuan**
- F-03.1 Teknisi yang ditugaskan (atau Admin/Pemilik) mengisi hasil diagnosa, estimasi biaya (satu angka total, Rupiah), dan perkiraan lama pengerjaan; tiket masuk tahap Konfirmasi biaya. Estimasi yang sudah Disetujui tidak bisa diubah; selisih biaya diselesaikan lewat biaya final (F-03.5).
- F-03.2 Admin/Pemilik/Teknisi yang ditugaskan mencatat keputusan pelanggan berdasarkan balasan di WA lewat tombol di detail tiket Konfirmasi biaya (F-03.8; sejak L-108, P56.3, membalik sebagian P32.2 yang memakai centang di dialog "Ubah Status"): Disetujui = "Pelanggan setuju, mulai dikerjakan" atau "Pelanggan setuju, tunggu part"; Ditolak = Admin/Pemilik membuka dialog Batal (alasan terisi otomatis), Teknisi memakai "Pelanggan menolak" yang mencatat ditolak (tiket tetap di Konfirmasi biaya). Dialog "Ubah Status" tetap bisa memindahkan tahap dengan centang "Pelanggan setuju estimasi <jumlah>" (wajib). Tercatat siapa dan kapan. Keputusan bisa diubah selama tiket masih di Konfirmasi biaya.
- F-03.3 Tahap Pengerjaan terkunci sampai estimasi Disetujui, kecuali tiket Express.
- F-03.4 Estimasi Ditolak tidak membatalkan tiket otomatis: tiket tetap di Konfirmasi biaya sampai Admin/Pemilik membatalkannya (F-02.6; alasan terisi otomatis, biaya cek diisi, boleh Rp0; teks di AFD F-03). Estimasi Ditolak tampil di kartu "perlu tindakan" di Beranda Admin dan Pemilik, tanpa layar Notifikasi (P18.22); jika yang menandai Ditolak adalah Admin/Pemilik, dialog Batalkan langsung terbuka.
- F-03.5 Biaya final diisi saat Selesai, nilai awal = estimasi, bisa diubah; kenaikan dari estimasi cukup dicatat tanpa persetujuan ulang.
- F-03.6 Tiket ditandai di daftar tiket ("Estimasi menunggu keputusan" atau "Estimasi ditolak, belum dibatalkan", L-97) dan di beranda jika sudah > 2 hari di Konfirmasi biaya tanpa keputusan, atau estimasinya Ditolak tetapi tiket belum dibatalkan.
- F-03.7 Kasus gagal: menekan Pengerjaan sebelum estimasi disetujui ditolak dengan pesan yang menyebut syaratnya (teks di AFD F-03).
- F-03.8 Tombol satu ketukan di detail tiket (L-108, P56.1 sampai P56.5): tiket Biasa mendapat tombol utama sesuai tahapnya, tanpa popup, dengan riwayat dan aturan yang sama seperti dialog "Ubah Status" (cek tiket basi, potong stok, izin peran, server menolak lompatan): Diterima = "Mulai diagnosa"; Diagnosa = "Ajukan estimasi <jumlah>" (estimasi tiket menjadi biaya yang diajukan; bila estimasi kosong muncul kotak angka kecil); Konfirmasi biaya = "Pelanggan setuju, mulai dikerjakan", "Pelanggan setuju, tunggu part", dan "Pelanggan menolak" (bila estimasi sudah Disetujui: "Lanjut dikerjakan" dan "Menunggu part"); Tunggu part = "Lanjut dikerjakan"; Pengerjaan = "Menunggu part". Persetujuan dicatat atas nama staf dan waktunya seperti centang di dialog. Satu-satunya tawaran WA yang menyusul adalah harga sesudah "Ajukan estimasi" (F-05.7). "Ubah Status" tetap ada untuk Selesai, Batal, dan tujuan lain, dan lencana status di daftar Servis tetap membuka dialog. Tiket Express tidak mendapat tombol ini.

**F-04 Halaman tracking pelanggan**
- F-04.1 Alamat: https://lacak.nuaraservice.my.id/<kode 10 karakter acak>; tanpa login. Hanya kode: alamat nomor tiket berurutan tidak dilayani (P31.2). Sebelum host lacak dipasang (L-44) link memakai host aplikasi dengan /t/<kode>, yang tetap terbuka sesudahnya.
- F-04.2 Tampil: nomor tiket, perangkat, tahap saat ini, riwayat tahap + waktu, kelengkapan dititipkan, garansi jasa dan garansi sparepart, tombol chat WA dan rute Google Maps workshop, serta teks pemberitahuan privasi (jika diisi Pemilik). Nama pelanggan dan nama teknisi tidak ditampilkan (P18.8). Riwayat hanya memuat nama tahap dan waktunya (P27.1). Tombol Rute menuju titik workshop dari Pengaturan; titik kosong = Maps mencari alamat toko, dan tombol tidak tampil bila titik dan alamat sama-sama kosong (P27.2). Garansi dihitung dari hari tiket menjadi Selesai dan tampil sebagai tanggal berakhir (0 = "Tanpa garansi") (P18.11).
- F-04.3 Tidak tampil: nomor WA, password/pola, kondisi fisik, catatan (termasuk catatan penanganan di riwayat), diagnosa, estimasi, biaya, pembayaran, nama staf. Server tidak mengirimnya sama sekali, bukan sekadar tidak dirender (migrasi 0114).
- F-04.4 Tiket yang belum Diambil dan bukan Dibatalkan: link selalu aktif. Setelah Diambil: aktif sampai 30 hari setelah yang lebih akhir antara garansi terpanjang berakhir dan hari Diambil (garansi 0 atau garansi yang sudah habis sebelum Diambil = 30 hari setelah Diambil; P18.11, P27.3). Tiket Dibatalkan atau Dikembalikan: aktif sampai 30 hari setelah Dibatalkan. Garansi dihitung dari hari Selesai. Tanggal menurut WIB dan hari terakhirnya masih aktif.
- F-04.5 Dibatalkan (P18.12): halaman lacak tidak berubah sendiri; pelanggan memuat ulang halaman untuk melihat tahap terbaru.
- F-04.6 Halaman termuat < 2 detik di koneksi 4G.
- F-04.7 Kasus gagal: kode salah atau link kedaluwarsa menampilkan pesan link tidak aktif + tombol chat WA Nuara (teks di AFD F-04).
- F-04.8 Tiket Dibatalkan atau Dikembalikan: riwayat menampilkan tahap Dibatalkan dan Dikembalikan (cap "Sudah Dikembalikan"); alasan batal, biaya cek, dan jumlah DP yang dikembalikan tidak tampil.
- F-04.9 Kaki halaman lacak memuat tautan kecil ke website Nuara (nuaraservice.my.id), dibuka di tab baru, tanpa mengirim alamat halaman (kode lacak) sebagai referrer (P35.1). Tampil juga di halaman link tidak aktif.

**F-05 Kabar status ke WA**
- F-05.1 Admin/Pemilik menekan tombol yang membuka WhatsApp (wa.me) ke nomor pelanggan dengan pesan terisi dari template, lalu menekan kirim di WhatsApp workshop. Tanpa API berbayar. Teknisi tidak melihat nomor WA pelanggan.
- F-05.2 Pesan tersedia untuk: Diterima (berisi nomor tiket + link tracking), Selesai (siap diambil), Diambil (ucapan terima kasih dan garansi), dan pesan terpisah "Minta ulasan" (permintaan ulasan + link ulasan Google, P26.2). Berlaku juga untuk tiket Express. Template bawaan untuk konfirmasi biaya, tunggu part, pengingat ambil, dan batal tetap tersedia (P18.9) dan ditawarkan otomatis sesudah tahap yang sesuai berubah (F-05.7).
- F-05.3 Pesan ulasan hanya ditawarkan jika link ulasan Google sudah diisi Pemilik.
- F-05.4 Saat tombol ditekan, tercatat jenis pesan, nama staf, dan waktu; tiket yang pesan "Diterima"-nya belum tercatat diberi penanda "Link belum dikirim" (di detail tiket dan kartu Beranda). Penanda hanya hilang lewat pengiriman dari aplikasi (P26.1) dan hanya untuk tiket yang belum diambil dan belum dibatalkan; tiket dari sebelum fitur ini dianggap sudah dikabari.
- F-05.5 Template awal disusun AI dan disetujui Pemilik sebelum dipakai; tanpa harga, jam buka, atau durasi garansi karangan.
- F-05.6 Kasus gagal: WhatsApp tidak terbuka -> tombol "Salin pesan" menyalin teks lengkap untuk ditempel manual.
- F-05.7 Penawaran sesudah status berubah (P32.4 sampai P32.6): dialog WhatsApp terbuka sendiri sesudah status tersimpan dengan template tahapnya terpilih dan tombol "Lewati"; hanya untuk Admin/Pemilik; perubahan oleh Teknisi tidak memicu apa pun dan tidak ada penanda baru. Serah dengan sisa tagihan tidak membuka dialog otomatis sampai teksnya disetujui Pemilik.

**F-06 Cetak tanda terima**
- F-06.1 Format thermal 58 mm dan 80 mm; ukuran dipilih Pemilik di Pengaturan.
- F-06.2 Isi: logo, nama, alamat workshop, WA workshop, nomor tiket, tanggal, nama + WA pelanggan (berbentuk lokal, 0812 3456 7890; P28.1), perangkat, keluhan, kelengkapan, kondisi fisik, QR link tracking, S&K dan teks pemberitahuan privasi dari Pengaturan (blok berjudul "PRIVASI" di bawah S&K; judul dan blok tidak dicetak jika belum diisi; P28.2), baris uang dengan diskon, tanpa rincian pembayaran per tanggal dan akun kas. Tanpa password/pola, tanpa kolom tanda tangan.
- F-06.3 Bisa dicetak dari laptop/PC (printer USB) dan HP Android (printer Bluetooth lewat aplikasi perantara RawBT).
- F-06.4 Cetak ulang bebas dari detail tiket.
- F-06.5 Kasus gagal: printer tidak merespons -> tanda terima tetap bisa dicetak ulang kapan saja; link tetap bisa dikirim lewat WA.

**F-07 Catat pembayaran**
- F-07.1 Admin/Pemilik mencatat pembayaran; satu pembayaran bisa dipecah ke beberapa akun kas (split). Jenisnya mengikuti tahap tiket: sebelum Selesai = DP; mulai Selesai, dan pada tiket Dibatalkan atau Dikembalikan = pelunasan. Di aplikasi (P18.2): DP berupa satu angka di tiket yang masuk ke satu akun kas, dan pelunasan lewat status Lunas dengan pembagian ke beberapa akun kas; tidak ada tabel pembayaran per transaksi.
- F-07.2 Diskon diisi Admin/Pemilik selama tahap Selesai (saat biaya final ada) lewat tombol di panel Biaya, bebas tanpa alasan, tercatat siapa dan kapan, dan tidak boleh melebihi sisa tagihan (biaya final dikurangi DP; lebih ketat daripada "biaya final" agar tak ada kelebihan bayar baru, P23.3). Dikunci begitu tiket Lunas; mundur dari Selesai menghapusnya (P23.2).
- F-07.3 Tagihan: mulai Selesai = biaya final - diskon; tiket Dibatalkan atau Dikembalikan = biaya cek; sebelum Selesai belum ditetapkan. Dibayar = DP + pelunasan - pengembalian (tanpa yang dibatalkan). Sisa = tagihan - dibayar (positif = kurang bayar, negatif = kelebihan bayar). Lunas jika tagihan sudah ditetapkan dan sisa = 0.
- F-07.4 DP sebelum Selesai tidak dibatasi patokan tagihan (tagihan belum ditetapkan). Setelah tagihan ditetapkan, pembayaran yang melebihi sisa ditolak (teks di AFD F-07).
- F-07.5 Tahap Diambil bagi tiket Selesai atau Lunas: bila sisa nol, langsung. Kurang bayar: Admin atau Pemilik boleh menyerahkan dengan alasan wajib yang tercatat, tanpa menunggu izin, dan Pemilik diberi tahu lewat kartu Beranda (P23.4; menggantikan "Minta izin Pemilik" dari P18.2). Kelebihan bayar: wajib dikembalikan lewat F-07.7. Tiket Dikembalikan tidak dikunci dan tanpa alasan (P18.4).
- F-07.6 Pembayaran salah dibatalkan dengan alasan (tetap terlihat, saldo kembali), lalu dicatat ulang; tidak bisa diedit atau dihapus. Di aplikasi (P18.2), koreksi pemasukan dilakukan lewat halaman Keuangan, bukan pembatalan per pembayaran.
- F-07.7 Kelebihan bayar (dibayar > tagihan, mis. biaya final lebih kecil dari DP, atau DP lebih besar dari biaya cek) dikembalikan lewat tombol "Kembalikan kelebihan": nominal maksimal sebesar kelebihan, dari akun kas yang dipilih, dicatat sebagai uang keluar (jenis `refund`); ditolak jika saldo akun kurang (F-11.2). Di aplikasi (P18.2), kelebihan DP dikembalikan otomatis saat Selesai, tanpa tombol terpisah.
- F-07.8 Nota pelunasan bisa dicetak (58/80 mm) atau ringkasannya dikirim lewat WA (wa.me). Isi: logo, nama, alamat, WA workshop, nomor tiket, tanggal, nama pelanggan, perangkat, biaya final, diskon, total dibayar, sisa, garansi jasa dan sparepart. Rincian pembayaran per tanggal dan akun kas tidak dicetak (P18.10).
- F-07.9 Kasus gagal: total split tidak sama dengan nominal ditolak dengan pesan yang menyebut kedua angka (teks di AFD F-07).
- F-07.10 Tiket yang dilunasi dengan biaya final Rp 0 wajib beralasan (L-101, P45 dan P48): Admin atau Pemilik mengisi alasan tertulis saat tiket MENJADI Lunas (termasuk Express "langsung lunas"); Selesai dengan biaya Rp 0 tetap dialog konfirmasi tanpa alasan. Alasan tersimpan sebagai entri riwayat internal tiket (tanpa kolom baru), terlihat di detail tiket bersama siapa dan kapan. Koreksi Biaya yang menurunkan tiket Lunas ke Rp 0 juga wajib alasan. Server menolak keduanya tanpa alasan. Tiket klaim garansi dikecualikan (Rp 0 memang wajar). Tiket lama yang sudah Lunas Rp 0 tanpa alasan tidak diubah otomatis; alasannya diisi manual (L-104). Teks di AFD F-07.

**F-08 Kelola akun staf**
- F-08.1 Hanya Pemilik: undang staf lewat email (nama, email, peran), ubah peran, ubah jadwal kerja. Staf mendaftar sendiri lewat undangan dan masuk dengan email dan password; password minimal 8 karakter (P18.6).
- F-08.2 Jadwal kerja: jam masuk dan pulang per hari (Senin-Minggu); hari tanpa jam = libur.
- F-08.3 Nonaktifkan: staf tidak bisa masuk, dan permintaan berikutnya dari sesi yang sedang aktif ditolak (status aktif dicek di setiap permintaan); nama tetap tampil di data lama. Akun yang sudah nonaktif boleh dihapus permanen oleh Pemilik; data lama tetap (P18.33).
- F-08.4 Reset password lewat tautan pemulihan ke email staf, bukan password sementara dari Pemilik (P18.6).
- F-08.5 Kasus gagal: username yang sudah dipakai ditolak dengan pesan di bawah kolom (teks di AFD F-08).
- F-08.6 Pemilik bisa mengaktifkan kembali akun yang dinonaktifkan (username tetap milik akun itu).
- F-08.7 Pemilik tidak bisa menonaktifkan atau mengubah peran akunnya sendiri; selalu ada minimal satu Pemilik aktif.

**F-09 Stok sparepart**
- F-09.1 Data sparepart: nama, jumlah stok, harga modal (rata-rata otomatis), harga jual, stok minimum. Semua barang stok juga bisa dijual langsung (F-17).
- F-09.2 Barang masuk: jumlah + harga beli + akun kas sumber; harga modal dihitung ulang rata-rata; tercatat sebagai uang keluar.
- F-09.3 Teknisi yang ditugaskan, Admin, Pemilik mencatat sparepart dipakai di tiket; stok berkurang. Sparepart tidak menambah tagihan, hanya menjadi modal tiket.
- F-09.4 Stok tidak boleh minus (pesan menyebut sisa stok, teks di AFD F-09). Part yang dibeli khusus untuk satu tiket dicatat sebagai beli dadakan (nama, harga, akun kas sumber) tanpa masuk stok.
- F-09.5 Sparepart yang batal dipasang bisa dikembalikan ke stok selama tiket belum Diambil atau Dikembalikan.
- F-09.6 Koreksi stok oleh Admin/Pemilik wajib alasan dan tercatat di Log Aktivitas (pencarian mencocokkan nama barang); layar riwayat mutasi per barang tidak dibuat (P18.25).
- F-09.7 Barang di bawah stok minimum ditandai "stok menipis".
- F-09.8 Modal dan profit per tiket hanya terlihat Pemilik. Harga modal barang di daftar stok (S-12, S-13) terlihat Pemilik dan Admin, karena Admin mengisi harga beli saat barang masuk.
- F-09.9 Sparepart bisa ditambahkan ke tiket langsung dari daftar tiket (S-04) dan dari daftar tiket Teknisi di beranda (S-03) lewat dialog cepat, tanpa membuka detail tiket; aturan F-09.3 dan F-09.4 tetap berlaku.
- F-09.10 Pembelian luar (beli dadakan, F-09.4) punya jenis part (L-102, P45, P49): wajib diisi untuk pembelian luar baru dan saat mengubah pembelian luar, diketik bebas dengan saran dari kategori barang di Stok dan jenis yang pernah dipakai, ejaan disamakan ("lcd" dan "LCD " dihitung sebagai "LCD"). Server tidak menolak jenis kosong, supaya bundel lama dan pemulihan cadangan tetap jalan. Laporan "Part terpakai di servis" menghitung pembelian luar per jenis part sebagai baris terpisah bertanda "pembelian luar", termasuk tiket Dibatalkan (uang sudah keluar, part tidak kembali ke stok); sebelumnya baris pembelian luar dikecualikan. Baris lama tanpa jenis tampil "Belum digolongkan" sampai penyesuaian data lama (L-104). Teksnya di AFD F-09.
- F-09.11 Rapikan inventaris (L-103, P45, P50): barang berharga modal Rp 0 ditandai "Modal belum diisi" di Kasir & Stok (chip netral di kartu, dan sel saringan di strip ringkasan yang menghitung dan menyaringnya) dan di form barang (petunjuk di bawah Harga Modal), hanya untuk Pemilik dan Admin (F-09.8), supaya laba servis dan penjualan tidak terhitung terlalu tinggi. Form tidak menolak modal Rp 0: hanya petunjuk, supaya barang titipan atau retur tetap bisa dicatat. Stok minimum diisi per barang, tanpa nilai bawaan. Mengisi modal tidak mengubah laba tiket atau penjualan yang sudah tercatat, karena barisnya menyimpan salinan harga modal saat dipakai. Harga modal dan stok minimum yang benar berasal dari Pemilik; daftar barang yang perlu diisi dibuat di L-104. Teksnya di AFD F-09.

**F-10 Absensi staf**
- F-10.1 Staf menekan Masuk/Pulang; waktu diambil dari server (WIB), juga bila staf menulis absen tanpa lewat tombol (L-83).
- F-10.2 Lokasi HP dicek terhadap titik workshop (Pengaturan). Absen masuk dan pulang hanya diterima dalam radius 100 m (tetap, tidak bisa diubah); di luar radius ditolak (teks di AFD F-10). Yang disimpan hanya jarak (meter), bukan koordinat; koordinat lama dikosongkan saat migrasi 0115 dan jaraknya dihitung dulu (P29.1).
- F-10.3 Izin lokasi ditolak atau GPS tidak terbaca: absen tetap tersimpan dengan tanda "lokasi tidak terverifikasi" (terlihat Pemilik di rekap).
- F-10.4 Terlambat jika jam masuk melewati jadwal hari itu + toleransi menit dari Pengaturan; jumlah menit terlambat dihitung dari jam masuk jadwal. Hari libur atau staf tanpa jadwal: tercatat hadir, tidak pernah terlambat (P29.2).
- F-10.5 Lupa Pulang: absensi ditandai "tanpa jam pulang"; Pemilik mengisi jam pulang dengan alasan. Pemilik juga bisa mencatat absensi manual dengan alasan.
- F-10.6 Staf melihat riwayat absensinya sendiri bulan ini; Pemilik melihat rekap semua staf per bulan (hadir, terlambat, tanpa jam pulang, total jam).
- F-10.7 Kasus gagal: menekan Masuk dua kali di hari yang sama ditolak dengan pesan yang menyebut jam absen pertama (teks di AFD F-10); satu absensi per staf per hari.

**F-11 Catat pengeluaran**
- F-11.1 Admin/Pemilik mencatat pengeluaran: tanggal, nominal, akun kas sumber, keterangan.
- F-11.2 Uang keluar apa pun (pengeluaran, barang masuk, beli dadakan, pengembalian kelebihan bayar, pindah saldo, koreksi saldo negatif) ditolak jika melebihi saldo akun sumber (teks di AFD F-11).
- F-11.3 Akun kas lahir bersaldo nol; saldo awal dicatat sebagai pemasukan "Modal" di Buku Kas dan salah ketik dikoreksi lewat "Hitung saldo" (P18.34). Saldo = jumlah mutasi kas yang tidak dibatalkan.
- F-11.4 Pindah saldo antar akun kas oleh Admin/Pemilik.
- F-11.5 Koreksi: pengeluaran/pindah saldo dibatalkan dengan alasan lalu dicatat ulang.
- F-11.6 Halaman Kas menampilkan mutasi per hari per akun kas untuk Admin/Pemilik.
- F-11.7 Koreksi saldo oleh Pemilik: penyesuaian plus atau minus pada satu akun kas dengan alasan wajib (mis. hasil hitung kas fisik), tercatat sebagai mutasi `adjustment` dan di riwayat perubahan; tidak boleh membuat saldo minus.

**F-12 Laporan keuangan bulanan**
- F-12.1 Hanya Pemilik. Per bulan (WIB): omzet, biaya barang, pengeluaran, profit. Omzet = biaya final - diskon tiket yang Diambil + biaya cek tiket yang Dibatalkan + total penjualan langsung. Biaya barang = modal sparepart terpakai di tiket (yang tidak dikembalikan ke stok) + beli dadakan + modal barang terjual langsung. Profit = omzet - biaya barang - pengeluaran. Di aplikasi, laba akhir juga dipotong beban langsung dan overhead, dan overhead bulan berjalan yang belum tercatat ditaksir dari rata-rata tiga bulan terakhir dan diberi tanda taksiran (P18.28). Pembayaran, DP, dan pengembalian tidak memengaruhi omzet (omzet mengikuti tagihan, bukan kas).
- F-12.2 Dasar bulan: tiket Diambil di bulan unit Diambil (omzet dan biaya barang; tiket Selesai yang belum diambil belum dihitung, dan angka Beranda memakai aturan yang sama, P30.1); tiket Dibatalkan atau Dikembalikan di bulan Dibatalkan (biaya cek, biaya barang yang tidak dikembalikan, beli dadakan); penjualan langsung di bulan penjualan. Penjualan, beli dadakan, dan pembayaran yang dibatalkan tidak dihitung.
- F-12.3 Jumlah tiket per status (masuk, selesai, diambil, dibatalkan, dikembalikan; masing-masing menurut tanggal masuk tahap itu), jumlah tiket masuk per jenis perangkat, kinerja per teknisi (tiket diambil + nilai servis).
- F-12.4 Setiap angka dibandingkan dengan bulan sebelumnya (selisih Rupiah/jumlah dan persen).
- F-12.5 Kasus gagal: bulan tanpa data menampilkan pesan bulan kosong (teks di AFD F-12).
- F-12.6 Laba bersih bulanan (L-100, P45): kartu Laba Rugi menampilkan "Laba bersih" berdampingan dengan "Prive" periode yang sama (keputusan Pemilik 2026-12-12). Laba bersih sama dengan Laba usaha, yaitu laba kotor dikurangi beban operasional; rumusnya tidak berubah dan tak ada angka "Sisa setelah prive". Prive tidak mengurangi laba karena bukan beban usaha. Diberi satu catatan: "Laba bersih sama dengan laba usaha. Prive adalah uang yang diambil pemilik dan tidak mengurangi laba." (bunyi diputuskan Pemilik di P47.2, menggantikan rencana catatan "unit diambil lawan uang keluar"). Tampil hanya pada periode yang sudah tutup dan punya beban operasional tercatat. Hanya Pemilik; teks di AFD F-12 butir 9.
- F-12.7 Laba per Merek (L-105, P53): kartu baru di Laporan, hanya Pemilik (keputusan Pemilik 2026-12-12). Satu baris per merek: unit, omzet, laba, dan batang laba, urut laba terbesar; tiket tanpa merek (terutama tiket lama yang belum terisi) dikumpulkan di baris "Tanpa merek" yang selalu paling bawah, sebesar apa pun labanya. Dasar periode, tanggal Diambil, rumus omzet dan laba sama dengan "Laba per Kategori Perangkat" (F-12.2), jadi jumlah unit, omzet, dan laba semua baris pada chip Semua sama dengan jumlah kartu kategori. Chip jenis perangkat (Semua, lalu satu chip per jenis perangkat yang punya unit diambil pada periode itu, dengan jumlah unitnya) menyaring daftarnya; pada satu jenis, jumlahnya sama dengan baris jenis itu di kartu kategori. Ejaan merek digabung tanpa membedakan huruf besar kecil dan spasi tepi ("Asus" dan "asus" satu baris). Sepuluh merek bernama teratas tampil, sisanya di balik tombol "Lihat semua (N)" (N = jumlah merek bernama). Teks di AFD F-12 butir 10.
- F-12.8 Peringatan laba mungkin terlalu tinggi (L-106, P53, P54): kartu di tab Ringkasan Laporan tepat di bawah Laba Rugi & Break-even, hanya Pemilik (seluruh halaman Laporan memang hanya untuk Pemilik). Pada tiket yang Diambil (himpunan Performa Teknisi, tanpa tiket Dibatalkan) dan penjualan kasir yang tidak batal dalam periode, kartu menghitung baris barang yang tersimpan bermodal Rp 0: barang stok dan pembelian luar (P54.3). Yang dibaca modal yang tersimpan di baris saat barang dipakai atau dijual, bukan modal barang sekarang, jadi laba lama tidak berubah saat modal barang diisi kemudian. Kartu menyebut jumlah tiket dan penjualan yang berbeda (satu tiket dengan dua baris bermodal Rp 0 dihitung sekali) dan daftar barang beserta jumlah tiket dan penjualannya, urut yang paling sering terkena, lima teratas dengan tombol "Lihat semua (N)". Nadanya "perlu dicek", bukan "salah", karena barang gratis juga bermodal Rp 0 dan tidak ada penanda gratis (P54.4). Barang stok yang modalnya masih Rp 0 menjadi tautan ke Kasir & Stok dengan saringan Modal belum diisi (F-09.11); barang yang modalnya sudah diisi sesudahnya tetap tampil bertanda "modal sudah diisi", begitu juga pembelian luar bertanda "pembelian luar", keduanya tanpa tautan. Tidak mengubah angka laba yang sudah ada; tanpa baris bermodal Rp 0 di periode itu kartu tidak tampil sama sekali. Tanpa migrasi database. Teks di AFD F-12 butir 11.
- F-12.9 Kerusakan terbanyak (L-107, P53, P55): kartu di tab Servis Laporan tepat di bawah Laba per Merek, hanya Pemilik. Peringkat jenis kerusakan (F-01.13) dari tiket yang MASUK dalam periode (tanggal dibuat), tanpa klaim garansi, bisa disaring per jenis perangkat. Tiap jenis memuat jumlah tiket (tiket Dibatalkan ikut, tiket dengan dua jenis dihitung di keduanya), rata-rata biaya final dan median hari pengerjaan. Dua angka terakhir hanya dari tiket Selesai atau Lunas karena biaya finalnya sudah ada, dan dasarnya tertulis ("dari 17 selesai"); biaya dihitung setelah diskon, seperti omzet, dan hari dari tanggal dibuat sampai tanggal selesai terakhir (P55.2, P55.4). Tulisan jenis yang hanya beda huruf besar kecil atau spasi tepi digabung. Tiket yang jenis kerusakannya kosong tidak ikut dihitung dan kartu menyebut berapa tiket yang terisi ("Terisi X dari Y tiket"; Y = tiket masuk periode itu tanpa klaim garansi), karena data lama baru terisi sebagian lewat L-104. Sepuluh jenis teratas dengan tombol "Lihat semua (N)" (P55.3). Datanya sudah dimuat halaman Laporan (tiket masuk periode), tanpa migrasi database. Teks di AFD F-12 butir 12.

**F-13 Beranda ringkasan**
- F-13.1 Pemilik: perlu tindakan (Konfirmasi biaya > 2 hari, estimasi Ditolak belum dibatalkan, siap diambil, Dibatalkan belum Dikembalikan, link belum dikirim, belum lunas, diserahkan dengan sisa tagihan), tiket aktif per tahap, kas hari ini per akun, stok menipis, absensi hari ini.
- F-13.2 Admin: sama dengan Pemilik tanpa modal/profit dan angka bulanan.
- F-13.3 Teknisi: "Meja saya" (tiket yang ditugaskan kepadanya, tugasnya, tombol absen) ditambah kartu hitungan toko tanpa Rupiah: perlu tindakan, unit masuk, servis terbaru, target jumlah unit, dan jumlah unit diambil per teknisi. Kartu Rupiah, target omzet, dan laba hanya Admin dan Pemilik (P34.1).
- F-13.4 Angka berubah sendiri saat data berubah (realtime).

**F-14 Data pelanggan + riwayat**
- F-14.1 Admin/Pemilik mencari pelanggan dari nama atau nomor WA; halaman pelanggan berisi nama, WA, dan riwayat semua tiket.
- F-14.2 Dibatalkan (P18.29): fitur Samarkan tidak dibuat. Pemilik menghapus pelanggan dari daftar Pelanggan, sedangkan nama dan nomor WA yang sudah disalin ke tiket lama tetap tampil.
- F-14.3 Daftar Pelanggan (L-96/P42): ringkasan di atas daftar bernama "Semua Pelanggan" dan "Servis Lebih dari Sekali" (pelanggan dengan lebih dari satu tiket); kartu "Ditampilkan" hanya muncul saat ada pencarian atau chip kategori aktif. Kartu dan baris tidak menampilkan kode ID; nomor HP menjadi pengenal. Nilai Rupiah per pelanggan berlabel "Nilai Tiket Lunas".

**F-15 Klaim garansi**
- F-15.1 Tombol "Klaim garansi" di tiket lama (Diambil) membuat tiket baru (nomor NS- berikutnya) yang terhubung ke tiket lama; pilih garansi jasa atau sparepart; biaya awal Rp0.
- F-15.2 Garansi yang dipilih sudah berakhir: tombol klaim tidak tersedia dan tampil tanggal berakhirnya (teks di AFD F-15). Klaim dibuat sebagai tiket biasa.
- F-15.3 Tiket klaim dibuat dengan estimasi Rp0 yang langsung Disetujui (tidak terkunci di Konfirmasi biaya); biaya final tetap bisa diisi lebih dari Rp0 saat Selesai.

**F-16 Pengaturan template**
- F-16.1 Hanya Pemilik: daftar keluhan per jenis perangkat, daftar kelengkapan, teks pesan WA (Diterima, Selesai, Diambil), S&K dan teks pemberitahuan privasi, link ulasan Google, ukuran printer (58/80 mm), akun kas + saldo awal, garansi awal (jasa, sparepart), titik lokasi workshop ("pakai lokasi saya sekarang"), toleransi terlambat (menit). Daftar keluhan per jenis perangkat berisi 16 keluhan awal dari nota landing page (P18.35), dan batas pengambilan unit di S&K 60 hari (dikonfirmasi P18.38).
- F-16.2 Sebelum layar ini ada, semua nilai diisi lewat data awal (BSD bagian 7).
- F-16.3 Kasus gagal: link ulasan yang bukan URL https ditolak dengan pesan di bawah kolom (teks di AFD F-16).

**F-17 Jual barang langsung**
- F-17.1 Admin/Pemilik memilih barang + jumlah, diskon (boleh), bayar (split boleh), lalu cetak atau kirim nota bernomor JL-0001 (empat digit, urut, terpisah dari NS-; P18.36). Penjualan sebelum L-87 tetap bernomor INV-xxxx dan tidak diubah; urutan JL mulai dari JL-0001 untuk penjualan baru (P33.4). Pembeli opsional dan dipilih dari pelanggan terdaftar; pembeli yang belum terdaftar ditambahkan dulu di menu Pelanggan, atau penjualan dicatat tanpa pembeli (P33.5). Isi nota: logo, nama, alamat, WA workshop, nomor JL, tanggal, nama pembeli (jika ada), daftar barang (nama, jumlah, harga satuan, subtotal), diskon, total, rincian pembayaran (akun kas, nominal).
- F-17.2 Jumlah melebihi stok ditolak dengan sisa stok; stok berkurang saat tersimpan.
- F-17.3 Penjualan salah dibatalkan dengan alasan; stok dan saldo kembali.

## 6. Di Luar Scope (jangan dikerjakan)
- Aplikasi di Play Store/App Store: dashboard tetap web (bisa dipasang sebagai PWA).
- Penggajian dari absensi: dicabut dari daftar ini; fitur penggajian di Keuangan tetap ada (P18.19).
- Booking/antre online pelanggan: pelanggan tetap lewat WA atau datang langsung.
- Ekspor ke Excel/CSV untuk Admin: ekspor CSV tetap ada hanya untuk Pemilik, di Pengaturan dan Laporan (P18.19, P18.23).
- Pembayaran online (payment gateway): pembayaran di workshop, dicatat staf.
- Multi-cabang/multi-bisnis: satu workshop.
- Kirim WA otomatis lewat API, push notification, kirim email, upload foto/file.
- Impor data dari FixMaster.
- Membuka kembali tiket yang sudah Diambil, Dibatalkan, atau Dikembalikan (final; salah tekan diperbaiki Pemilik lewat bantuan AI dan dicatat di IPD).
- Login dengan username tanpa email: tidak dibuat. Login memakai email dan undangan Pemilik, dan pemulihan password lewat email (P18.6).
- Migrasi ke Supabase self-host di VPS (rencana Pemilik setelah rilis; kode dijaga tetap Postgres standar).

> [!note] Fitur di luar PRD awal yang dipertahankan (P18.19, P18.24)
> Supplier dan pesanan beli, Tugas internal (Teknisi hanya melihat tugas miliknya), Kalkulator Biaya, Log Aktivitas (Pemilik), penggajian di Keuangan, dan ekspor CSV (Pemilik). Menu Admin dan Pemilik tetap seperti aplikasi sekarang; menu Teknisi: Beranda, Tiket, Absensi, Tugas.

## 7. Kebutuhan Non-Fungsional
- Performa: halaman tracking < 2 detik di 4G; halaman dashboard < 3 detik di 4G; buat tiket <= 2 menit.
- Keamanan & privasi: UU PDP Indonesia; password/pola unit terenkripsi dan dihapus saat Diambil/Dibatalkan; GPS hanya jarak; riwayat perubahan data penting (BSD bagian 8); pemberitahuan privasi singkat (teks dari Pemilik) di tanda terima dan halaman tracking.
- Aksesibilitas: WCAG 2.2 AA.
- Perangkat/browser yang didukung: laptop/PC Windows (Chrome/Edge), HP Android (Chrome), iPhone (Safari), tablet; dua versi mayor terakhir.
- Bahasa UI, mata uang, zona waktu: Bahasa Indonesia, IDR tanpa desimal (Rp1.250.000), Asia/Jakarta (WIB), tanggal "2 Nov 2026".

## 8. Asumsi, Risiko Produk, Dependensi
- Asumsi: tidak ada yang tersisa; 8 asumsi dari update 2026-11-04 disetujui Pemilik pada 2026-11-04 (log A3a, A6a, A15a sampai A15f) dan isinya sudah menjadi kriteria di F-02, F-03, F-04, F-05, F-06, F-07, F-08, F-09, F-11, F-12, F-15, F-16, F-17.
- Risiko produk terbesar: staf kembali ke cara lama -> mitigasi: buat tiket <= 2 menit, pelanggan lama terisi dari nomor WA, alur dan istilah tahap mengikuti FixMaster, peralihan setelah semua fitur siap.
- Risiko produk: nomor WA salah ketik sehingga link tidak sampai -> mitigasi: validasi format (F-01.3), penanda "Link belum dikirim" (F-05.4).
- Risiko produk: cetak thermal dari Android gagal -> mitigasi: diuji di printer asli sebelum rilis (IPD), cetak ulang dan WA sebagai cadangan.
- Risiko produk: Vercel Hobby melarang pemakaian komersial menurut ketentuan Vercel (https://vercel.com/docs/limits/fair-use-guidelines); Pemilik memutuskan tetap memakai Hobby (2026-11-04) -> akun atau proyek bisa dijeda atau ditutup Vercel sewaktu-waktu -> mitigasi: kode tidak memakai fitur khusus Vercel sehingga bisa dipindah ke VPS (rencana Pemilik), backup mingguan (L-32), pantau email dari Vercel.
- Risiko produk: proyek Supabase gratis dijeda jika tidak ada aktivitas database 7 hari (mis. workshop libur panjang) -> mitigasi: pulihkan lewat dashboard Supabase; proyek produksi baru dibuat saat rilis (L-36) supaya tidak menganggur selama build.
- Dependensi: Vercel (hosting, paket Hobby), Supabase (Auth + Postgres + Realtime), domain nuaraservice.my.id (perpanjangan tahunan), WhatsApp (wa.me), Google Maps (rute), RawBT (cetak Bluetooth Android), GitHub (kode, CI, backup).

## 9. Pertanyaan Terbuka
- Tidak ada. Nilai yang menunggu Pemilik (nama akun staf, akun kas + saldo awal, durasi garansi awal, S&K, teks pemberitahuan privasi, link ulasan Google, titik lokasi, toleransi terlambat) diisi saat langkah IPD terkait dan tidak dikarang.
