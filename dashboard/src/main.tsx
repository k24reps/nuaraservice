import { isTrackHost } from './lib/trackHost';
import { prefetchTrack } from './data/track-client';

// Titik masuk tunggal, sengaja hampir kosong. Pelanggan yang membuka link lacak hanya perlu halaman
// lacak, bukan sesi login, Supabase, dan seluruh dashboard (±80 kB gzip yang tak terpakai di
// jaringan seluler, F-04.6). Jadi di sini hanya dua hal: memulai pertanyaan ke server SEKARANG
// (selagi kode halaman masih diunduh), lalu memuat titik masuk yang sesuai.
const onTrackHost = isTrackHost();
prefetchTrack(window.location.pathname, onTrackHost);

// Dua `import()` yang bentuknya sama di cabang if/else dilebur pengecil kode menjadi satu pemanggilan
// dengan SATU daftar preload (milik appMain), jadi host lacak ikut mengunduh Supabase dan seluruh
// dashboard. Bentuk yang berbeda (then vs await) mencegah peleburan itu; dijaga trackEntry.test.ts
// dan angka build di IPD (L-89).
if (onTrackHost) {
  void import('./trackMain').then((m) => m.mount());
} else {
  const m = await import('./appMain');
  m.mount();
}
