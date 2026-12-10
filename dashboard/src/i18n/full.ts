import { id } from './id';
import { registerBase } from './registry';

// Kamus penuh untuk dashboard (L-91). Diimpor PERTAMA di appMain.tsx dan oleh tes (test/setup.ts),
// sebelum modul yang membaca teks. Host lacak tidak boleh mengimpor berkas ini.
registerBase(id);
