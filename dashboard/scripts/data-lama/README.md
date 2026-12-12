# Penyesuaian data lama ke format baru (L-104)

Alat untuk mengisi data servis lama dengan field yang baru ditambahkan di L-99 sampai L-103:
**merek**, **jenis kerusakan**, **jenis part pembelian luar**, dan **alasan tiket Lunas Rp 0**.
Alat membaca data tiket dan barang, menyusun usulan sebagai CSV untuk diperiksa Pemilik, lalu membuat satu
berkas SQL. Alat tidak pernah tersambung ke database. Datanya datang dari **ekspor tabel baca-saja** (cara yang
dipilih Pemilik, P52.1) atau dari berkas Backup menu Pengaturan (tetap didukung). SQL-nya dijalankan di Supabase
sesudah Pemilik menyetujui CSV: oleh Pemilik sendiri, atau oleh sesi laptop "hi" atas persetujuan Pemilik (P52.2).

Node 18 ke atas saja yang dibutuhkan; tanpa `npm install`.

## Yang diisi dan yang tidak

| Diisi (hanya bila masih kosong) | Tidak disentuh |
|---|---|
| `services.brand` (merek) | Harga modal, harga jual, stok, stok minimum barang |
| `services.damage_types` (jenis kerusakan) | Saldo akun kas, pemasukan, pengeluaran, biaya final, DP |
| `partType` pada baris pembelian luar (di dalam `services.spareparts`) | Tulisan perangkat, keluhan, status, nomor, tanggal |
| Satu entri riwayat internal pada tiket Lunas Rp 0 | Riwayat lama (hanya ditambah, tidak diubah) |

Barang bermodal Rp 0 dan stok minimum hanya didaftar (`barang-modal-nol.csv`). Pengisiannya lewat
Kasir & Stok: saringan "Modal belum diisi" dan form Ubah barang. Alasannya: modal dan stok minimum
tidak bisa ditebak dari data, dan nilai yang salah mengubah laba.

## Persiapan

1. Migrasi **0122, 0123, dan 0124** sudah terpasang di Supabase. Urutan rilis: migrasi dulu, baru bundel baru.
2. Ambil data, salah satu dari dua cara:
   - **Ekspor tabel baca-saja** (disarankan). Dari mesin yang punya akses baca ke database (sesi "hi" di laptop,
     WSL Ubuntu), jalankan dari folder tujuan yang di luar repo:

     ```bash
     mkdir -p ~/data-lama/tabel && cd ~/data-lama/tabel
     psql "$DATABASE_URL" -q -f <jalur-repo>/dashboard/scripts/data-lama/ekspor-baca.sql
     ```

     Hasilnya `services.json`, `inventory_items.json`, `organizations.json`, dan `meta.json` (waktu ekspor dan jumlah
     baris, dipakai alat untuk mendeteksi ekspor yang terpotong). Skrip hanya berisi `SELECT` di dalam transaksi
     `read only`. Kolom nama pelanggan, nomor WA, dan sandi atau pola unit tidak diambil; dari riwayat hanya catatan
     "Biaya final Rp 0:" yang dibawa. Tanpa `psql`, kolom yang sama (lihat `ekspor-baca.sql`) boleh diambil lewat REST
     dan disimpan dengan nama berkas yang sama. Kolom lain yang ikut terbawa dibuang alat, dan namanya dicatat di
     `ringkasan.txt`.
   - **Backup**: aplikasi, Pengaturan, Sistem, unduh cadangan. Simpan di luar repo, misalnya `~/data-lama/backup.json`.
3. Folder hasil dan folder ekspor juga di luar repo. CSV dan ekspor memuat teks keluhan dari nota pelanggan (nama dan
   nomor WA tidak ikut), jadi jangan diunggah atau di-commit.

## Langkah

Semua perintah dari folder `dashboard/`.

```bash
node scripts/data-lama/usulan.mjs --tabel ~/data-lama/tabel ~/data-lama/hasil   # dari ekspor tabel
node scripts/data-lama/usulan.mjs ~/data-lama/backup.json ~/data-lama/hasil      # atau dari Backup
```

Hasilnya di folder hasil:

| Berkas | Isi | Yang dilakukan Pemilik |
|---|---|---|
| `ringkasan.txt` | Hitungan yakin, ragu, dan kosong | Dibaca |
| `usulan-tiket.csv` | Usulan merek dan jenis kerusakan per tiket | Periksa dan isi kolom `merek_disetujui` dan `jenis_disetujui` |
| `usulan-pembelian-luar.csv` | Usulan jenis part per baris pembelian luar | Periksa dan isi kolom `jenis_disetujui` |
| `lunas-rp0.csv` | Tiket Lunas Rp 0 yang akan diberi satu catatan alasan yang sama | Hapus baris tiket yang tidak boleh diberi catatan |
| `barang-modal-nol.csv` | Barang bermodal Rp 0 atau stok minimum kosong | Hanya dibaca; diisi lewat aplikasi |

### Memeriksa CSV

Berkas dibuka di Excel atau Google Sheets (pemisah titik koma atau koma, keduanya terbaca). Jangan mengubah
baris judul dan kolom `id`, `urutan`, `nama_part`.

- **yakin**: nilai sudah terisi di kolom `*_disetujui`. Ubah atau kosongkan bila salah.
- **ragu**: kolom `*_disetujui` sengaja **kosong**, dan kolom `*_kandidat` memuat dugaan. Ketik nilainya bila
  dugaan benar; dibiarkan kosong berarti tiket itu tidak diubah.
- **kosong**: tidak ada petunjuk. Boleh diisi sendiri atau dibiarkan.
- **sudah ada**: tiket itu sudah terisi (dari aplikasi); tidak diubah.
- Beberapa jenis kerusakan dalam satu sel dipisah ` | ` (spasi, garis tegak, spasi). Maksimal 12 jenis, tiap jenis
  80 huruf. Pakai teks chip persis seperti di form tiket supaya chip-nya tampil terpilih.
- Merek maksimal 60 huruf, jenis part 60 huruf. Ejaan mengikuti yang sudah dipakai ("asus" otomatis menjadi
  "Asus" bila "Asus" sudah ada), sama seperti isian merek di form tiket.

Lalu buat SQL:

```bash
node scripts/data-lama/buat-sql.mjs --tabel ~/data-lama/tabel ~/data-lama/hasil
node scripts/data-lama/buat-sql.mjs ~/data-lama/backup.json ~/data-lama/hasil    # jika sumbernya Backup
```

Gunakan sumber yang **sama** dengan langkah pertama. Bila ada baris yang salah (id bukan UUID, tiket tidak
ada di sumber, isian terlalu panjang, nama part berbeda dari sumber), semua masalahnya dilaporkan sekaligus
dan SQL tidak ditulis. Kepala `data-lama.sql` mencatat sumbernya dan sidik jari SHA-256-nya.

### Menjalankan SQL

Prasyarat, semuanya sebelum menekan Run:

1. Pemilik sudah menyetujui isi CSV yang dipakai membuat `data-lama.sql` (tertulis di percakapan).
2. Backup **baru** diunduh dan disimpan (aplikasi, Pengaturan, Sistem). Alat tidak membacanya; ia titik pulih, dan
   memulihkannya mengganti seluruh data.
3. Migrasi 0122 sampai 0124 terpasang. Cek di SQL Editor: kueri di bawah harus mengembalikan `2`.

   ```sql
   select count(*) from information_schema.columns
   where table_name = 'services' and column_name in ('brand', 'damage_types');
   ```

Lalu buka Supabase, SQL Editor, tempel isi `data-lama.sql`, jalankan satu kali.

Hasil yang diharapkan: pesan `Penyesuaian data lama selesai; ringkasan uang dan stok tidak berubah.`
Bila ada galat, seluruh transaksi dibatalkan dan tidak ada yang berubah.

**Bila sesi laptop yang menjalankannya** (keputusan Pemilik P52.2): sesi hanya menempelkan isi `data-lama.sql` hasil
alat dari clipboard (jangan diketik ulang dan jangan diubah) dan menekan Run satu kali. Pada galat apa pun ia berhenti,
tidak menjalankan ulang dan tidak mengubah SQL-nya, lalu melaporkan teks galat dan hasil ke Pemilik. Sesi itu tidak
menulis SQL sendiri ke produksi.

Skrip menjalankan semuanya dalam satu transaksi. Sebelum `commit`, ringkasan uang dan stok (jumlah dan total
tiket, biaya final, DP, pengeluaran, pemasukan, penjualan, saldo akun kas, stok, stok minimum, modal, harga jual,
sidik jari suku cadang selain `partType`, jumlah riwayat selain catatan baru) dibandingkan dengan keadaan
sebelumnya; beda sedikit pun, transaksi dibatalkan.

Aman dijalankan dua kali: tiket yang sudah terisi dilewati. Tiket yang diisi di aplikasi sejak data diambil
juga tidak ditimpa.

### Memeriksa hasil

```sql
-- Sisa tiket tanpa merek dan tanpa jenis kerusakan (yang ragu dan kosong tetap ada)
select count(*) filter (where btrim(brand) = '')            as tanpa_merek,
       count(*) filter (where damage_types = '[]'::jsonb)   as tanpa_jenis
from services where deleted_at is null;

-- Tiket yang diberi catatan alasan Rp 0
select service_no from services
where history @> '[{"byName": "Penyesuaian data lama"}]'::jsonb;

-- Pembelian luar tanpa jenis part
select s.service_no, e->>'name' as nama
from services s, jsonb_array_elements(s.spareparts) e
where s.deleted_at is null and e->>'kind' = 'manual' and not (e ? 'partType');
```

## Hal yang perlu diketahui

- **Tulisan perangkat tidak berubah.** "iPhone 11" tetap "iPhone 11"; merek "Apple" tersimpan di kolom sendiri.
  Saat tiket itu diubah lewat form, isian Model berisi tulisan lama dan Merek terisi, sehingga simpan berikutnya
  menulis "Apple iPhone 11". Tiket yang tidak disentuh tidak berubah.
- **"HP" dibaca sebagai handphone, bukan merek,** di kategori ponsel; di Laptop/PC dan Printer "HP" adalah merek.
- **Alasan Rp 0.** Tiket Lunas Rp 0 lama (bukan klaim garansi, belum punya entri "Biaya final Rp 0:") diberi
  satu catatan internal yang sama: "Biaya final Rp 0: alasan tidak tercatat (data lama)". Alasan sebenarnya tidak
  diketahui; catatan itu hanya membuat tiketnya konsisten dengan aturan baru (keputusan Pemilik, P51.3).
- **Jenis kerusakan** dipilih dari daftar keluhan jenis perangkat tiket itu, persis seperti yang ditampilkan form.
  Potongan keluhan yang sama dengan teks chip (keluhan lama ditulis "a, b, c") dianggap yakin. Pola kata kunci
  yang kuat dianggap yakin; yang bisa bermakna lain hanya menjadi kandidat.
- **Merek** diambil dari kamus (`kamus.mjs`): dua merek berbeda dalam satu tulisan, kategori kustom, atau hanya
  nomor seri tanpa nama merek dianggap ragu.
- Tiket yang dihapus-lunak tidak masuk usulan dan tidak diubah.

## Menyesuaikan kamus

Merek, aturan jenis kerusakan, dan aturan jenis part ada di `kamus.mjs`. Menambah merek atau kata kunci tidak
mengubah aplikasi, hanya hasil usulan. Daftar keluhan bawaan di sana adalah salinan `DEFAULT_COMPLAINTS_BY_CATEGORY`;
tes `data-lama.test.mjs` gagal bila salinannya menyimpang dari aplikasi atau ada chip tanpa aturan.

## Pengujian

```bash
npm run test                                       # tes alat (data-lama.test.mjs), bagian dari tes biasa
bash scripts/simulasi/jalankan-data-lama.sh        # alur penuh di PostgreSQL 16 lokal
```

`jalankan-data-lama.sh` memasang semua migrasi dan satu toko, menyisipkan tiket lama tiruan (nama pelanggan sengaja
terisi), menyusun Backup tiruan, dan menjalankan `ekspor-baca.sql` ke JSON. Alat dijalankan lewat kedua jalur; keduanya harus
menghasilkan empat CSV dan SQL yang sama, dan tak satu pun boleh memuat nama pelanggan. Lalu ia meniru Pemilik menyunting
CSV, menerapkan `data-lama.sql` (jalur tabel) dua kali, memeriksa hasilnya, dan membuktikan bahwa sepuluh macam perubahan
uang atau stok yang disisipkan ke skrip dibatalkan penjaganya. Yang tidak teruji di sana: SQL Editor Supabase itu sendiri,
hak akses baca di database produksi, dan data produksi.
