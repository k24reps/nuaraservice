/**
 * Kamus Indonesia khusus halaman lacak pelanggan (L-91, F-04.6).
 *
 * Halaman lacak dibuka pelanggan di jaringan seluler dan tak boleh mengunduh kamus penuh
 * (`id.ts`, ±34 kB gzip, semua teks dashboard). Hanya teks yang dipakai halaman itu ada di sini;
 * `id.ts` menyebarkannya ke kamus penuh, jadi dashboard dan kamus Inggris tak berubah.
 *
 * Teks baru untuk halaman lacak ditulis DI SINI. `useTrackT()` hanya menerima kunci dari berkas ini,
 * jadi kunci yang tertinggal di `id.ts` menjadi galat TypeScript saat build, bukan teks mentah
 * (mis. "statusLabel.garansi") di layar pelanggan.
 */
export const idTrack = {
  'common.loading': 'Memuat…',
  'common.retry': 'Coba lagi',
  'services.pickedUp': 'Diambil',
  'serviceDetail.noWarranty': 'Tanpa garansi',
  // ---------- Label status servis lengkap (badge, riwayat) ----------
  'statusLabel.diterima': 'Diterima',
  'statusLabel.diagnosa': 'Diagnosa',
  'statusLabel.konfirmasi': 'Konfirmasi Biaya',
  'statusLabel.tunggu': 'Tunggu Sparepart',
  'statusLabel.pengerjaan': 'Pengerjaan',
  'statusLabel.selesai': 'Selesai',
  'statusLabel.lunas': 'Lunas',
  'statusLabel.batal': 'Dibatalkan',
  // S&K servis (lib/business/serviceTerms). Teks pasal tetap; toko hanya mengatur angka.
  'terms.title': 'Syarat & Ketentuan',
  'terms.version': 'Versi {date}. Unit Anda mengikuti versi yang tercantum di nota.',
  'terms.intake.title': 'Penerimaan dan biaya',
  'terms.intake.body':
    'Kondisi dan kelengkapan unit dicatat di tanda terima. Biaya awal adalah estimasi. Bila ditemukan kerusakan lain saat dibongkar atau biayanya berubah, kami minta persetujuan Anda sebelum mengerjakan.',
  'terms.data.title': 'Data',
  'terms.data.body': 'Cadangkan data Anda sebelum servis. Bila perbaikan berisiko menghapus data, kami beri tahu lebih dulu.',
  'terms.cancel.title': 'Pembatalan',
  'terms.cancel.body':
    'Bila servis dibatalkan atau unit tidak bisa diperbaiki, DP dikembalikan setelah dikurangi harga sparepart yang sudah dipesan atas persetujuan Anda.',
  'terms.cancel.bodyFee':
    'Bila servis dibatalkan atau unit tidak bisa diperbaiki, DP dikembalikan setelah dikurangi biaya pengecekan {fee} dan harga sparepart yang sudah dipesan atas persetujuan Anda.',
  'terms.warranty.title': 'Garansi',
  'terms.warranty.body':
    'Masa garansi dihitung sejak kami kabari unit selesai, bukan sejak unit diambil. Tanggal akhirnya tercantum di nota. Garansi berlaku untuk kerusakan yang diperbaiki dan sparepart yang diganti. Garansi tidak berlaku untuk kerusakan akibat kesalahan pemakaian (human error), misalnya unit jatuh, tertekan, atau terkena cairan, juga bila segel rusak atau unit dibongkar pihak lain.',
  'terms.pickup.title': 'Pengambilan',
  'terms.pickup.body':
    'Unit diserahkan kepada pembawa nota atau kode lacak setelah biaya dilunasi. Bila nota hilang, tunjukkan identitas yang sesuai dengan nama di tiket.',
  'terms.limit.title': 'Batas pengambilan',
  'terms.limit.body': 'Ambil unit paling lambat {days} hari setelah kami kabari unit selesai.',
  'terms.limit.fee': 'Setelah itu berlaku biaya simpan {fee} per hari.',
  'terms.extra.title': 'Ketentuan tambahan',
  'tracking.throttled': 'Terlalu banyak pencarian. Coba lagi dalam {seconds} detik.',
  'tracking.noOrg': 'Tautan tidak lengkap. Gunakan tautan lacak yang dikirim toko.',
  'tracking.pickedUpStatus': 'Sudah Diambil',
  'tracking.returnedStatus': 'Sudah Dikembalikan',
  'tracking.subtitle': 'Pantau perbaikan perangkatmu di sini.',
  'tracking.searchAnother': 'Lacak nomor servis lain',
  'tracking.numberLabel': 'Nomor servis',
  'tracking.numberPh': 'Contoh: FM-0001',
  'tracking.searchAnotherCode': 'Lacak kode lain',
  'tracking.codeLabel': 'Kode lacak',
  'tracking.codePh': 'Contoh: 7K3M9QXR2D',
  'tracking.track': 'Lacak',
  'tracking.searchHint': 'Nomornya ada di nota penerimaan dan di pesan WhatsApp dari toko. Halaman ini menampilkan status pengerjaan dan masa garansi, tanpa perlu masuk akun.',
  'tracking.codeHint': 'Kodenya 10 huruf dan angka di akhir alamat lacak, tepat di bawah QR pada nota. Halaman ini menampilkan status pengerjaan dan masa garansi, tanpa perlu masuk akun.',
  'tracking.loadFailed': 'Status servis belum bisa dimuat.',
  'tracking.loadFailedHint': 'Biasanya karena koneksi internet sedang lemah. Nomor yang kamu masukkan tidak berubah, cukup coba lagi.',
  // {no} dirender tebal oleh TrackingPage; kalimatnya tetap satu kunci.
  'tracking.notFound': 'Nomor {no} tidak ditemukan.',
  'tracking.notFoundHint': 'Pastikan nomor diketik persis seperti pada nota, dan tautan yang kamu buka berasal dari toko tempat unitmu diservis.',
  'tracking.notFoundHintCode': 'Cocokkan dengan kode di akhir alamat lacak pada nota. Huruf O dan angka 0, juga I atau L dan angka 1, dianggap sama.',
  'tracking.statusLabel': 'Status pengerjaan',
  'tracking.updated': 'Diperbarui {when}',
  'tracking.unpickup': 'Tanda ambil dibatalkan',
  'tracking.returned': 'Dikembalikan',
  'tracking.unreturned': 'Tanda dikembalikan dibatalkan',
  'tracking.warranty': 'Garansi',
  'tracking.labor': 'Jasa',
  'tracking.until': 's/d {date}',
  'tracking.parts': 'Sparepart',
  'tracking.contact': 'Kontak Toko',
  'tracking.shopNote': 'Catatan Toko',
  'tracking.poweredBy': 'Nuara Service',
  'tracking.website': 'Kunjungi nuaraservice.my.id',
  'tracking.next.pickedUp': 'Unit sudah diambil dari toko. Tidak ada lagi yang perlu kamu lakukan.',
  'tracking.next.returned': 'Unit sudah dikembalikan dari toko. Tidak ada lagi yang perlu kamu lakukan.',
  'tracking.next.ready': 'Perbaikan sudah selesai. Unit siap diambil di toko pada jam operasional. Tunjukkan nomor servis ini saat pengambilan.',
  'tracking.next.confirm': 'Menunggu persetujuanmu atas estimasi biaya. Hubungi toko untuk melanjutkan atau membatalkan pengerjaan.',
  'tracking.next.cancelled': 'Pengerjaan dihentikan. Unit bisa diambil kembali di toko. Hubungi toko bila memerlukan penjelasan.',
  'tracking.next.waitingParts': 'Pengerjaan menunggu sparepart tiba. Tidak ada yang perlu kamu lakukan. Toko akan mengabari begitu berlanjut.',
  'tracking.next.inProgress': 'Unit sedang ditangani teknisi. Tidak ada yang perlu kamu lakukan. Buka halaman ini lagi nanti untuk perkembangan terbaru.',
  'tracking.justNow': 'baru saja',
  'tracking.minutesAgo': '{n} menit lalu',
  'tracking.hoursAgo': '{n} jam lalu',
  'tracking.yesterday': 'kemarin',
  'tracking.daysAgo': '{n} hari lalu',
  'tracking.notaTitle': 'Nota Servis',
  'tracking.deviceLabel': 'Perangkat',
  'tracking.categoryLabel': 'Jenis',
  'tracking.flowTitle': 'Alur servis',
  'tracking.chatWa': 'Chat WhatsApp',
  'tracking.route': 'Rute',
  'tracking.accessoriesLabel': 'Kelengkapan dititipkan',
  'tracking.privacy': 'Pemberitahuan privasi',
  'tracking.inactive': 'Link ini tidak ditemukan atau sudah tidak aktif.',
  'tracking.inactiveHint': 'Tanyakan status servismu lewat WhatsApp.',
  'tracking.inactiveWa': 'Halo {shop}, saya ingin menanyakan status servis saya. Link lacak saya sudah tidak aktif.',
  'tracking.rateLimited': 'Terlalu banyak permintaan lacak dari jaringan ini.',
  'tracking.rateLimitedHint': 'Tunggu sekitar satu menit, lalu coba lagi. Kodenya tidak salah.',
  'tracking.codeInvalid': 'Kode lacak terdiri dari 10 huruf dan angka, seperti di akhir alamat pada nota.',
} as const;

export type TrackKey = keyof typeof idTrack;
export type TrackDictionary = Record<TrackKey, string>;
