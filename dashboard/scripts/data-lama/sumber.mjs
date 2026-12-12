/** Memilih sumber data alat data lama (L-104): berkas Backup, atau folder ekspor tabel dengan `--tabel`. */
import { bacaBackup } from './backup.mjs';
import { bacaTabel } from './tabel.mjs';

/** `[jalur, folder]` atau `['--tabel', jalur, folder]`; `null` bila argumennya kurang. */
export function bacaArgumen(argumen) {
  const tabel = argumen[0] === '--tabel';
  const [jalur, folder] = tabel ? argumen.slice(1) : argumen;
  return jalur && folder ? { tabel, jalur, folder } : null;
}

/** `{ data, sidikJari }` dengan `data` berbentuk Backup, dari sumber mana pun yang dipilih. */
export const bacaSumber = ({ tabel, jalur }) => (tabel ? bacaTabel(jalur) : bacaBackup(jalur));
