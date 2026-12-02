#!/usr/bin/env bash
# Uji KEADAAN AKHIR (L-83): semua migrasi dipasang sampai yang terbaru, toko uji diisi
# (satu-toko.sql), lalu setiap uji-*.sql dijalankan TANPA baris `\i /tmp/<migrasi>.sql`.
# jalankan.sh membuktikan satu migrasi tepat sesudah dipasang; skrip ini membuktikan migrasi
# yang lebih baru tidak merusak jaminan migrasi sebelumnya. Contoh nyata: 0107 menolak upsert
# tiket lama yang dijamin 0106, dan hanya terlihat di sini (audit 2 Des 2026).
#
#   bash scripts/simulasi/jalankan-akhir.sh            # semua uji
#   bash scripts/simulasi/jalankan-akhir.sh uji-0106.sql uji-0118.sql
#
# Blok di antara `-- [hanya-saat-migrasi]` dan `-- [/hanya-saat-migrasi]` dilewati: isinya memeriksa
# pengisian data lama (backfill) atau perilaku yang sengaja diganti migrasi sesudahnya (alasannya
# ditulis di blok itu). Jangan memakai penanda ini untuk menyembunyikan regresi.
# Dijalankan dari folder dashboard/. Keluar bukan 0 bila ada uji yang tidak lulus.
set -euo pipefail
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/scripts/simulasi"
WORK="$(mktemp -d)"
chmod 755 "$WORK"
PORT="${PORT:-55434}"
RUN_AS=()
[ "$(id -u)" = 0 ] && RUN_AS=(su postgres -c)
pgrun() { if [ ${#RUN_AS[@]} -gt 0 ]; then "${RUN_AS[@]}" "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$WORK"
pgrun "$PG_BIN/initdb -D $WORK/data -A trust -U postgres" >/dev/null
pgrun "$PG_BIN/pg_ctl -D $WORK/data -o '-p $PORT -k $WORK' -l $WORK/server.log start" >/dev/null
trap 'pgrun "$PG_BIN/pg_ctl -D $WORK/data stop -m fast" >/dev/null 2>&1; rm -rf "$WORK"' EXIT
sleep 1
P=(psql -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f "$HERE/tiruan-supabase.sql" >/dev/null 2>&1
for f in "$REPO"/supabase/migrations/0*.sql; do
  sed -E '/create extension if not exists (pg_cron|pg_net)/Id' "$f" > "$WORK/cur.sql"
  "${P[@]}" -1 -f "$WORK/cur.sql" >/dev/null 2>&1 || { echo "GAGAL di $(basename "$f")"; "${P[@]}" -1 -f "$WORK/cur.sql" 2>&1 | grep -i error | head -3; exit 1; }
done
"${P[@]}" -f "$HERE/satu-toko.sql" >/dev/null
echo "Semua migrasi terpasang (sampai $(basename "$(ls "$REPO"/supabase/migrations/0*.sql | tail -1)")), dengan satu toko."

if [ $# -gt 0 ]; then DAFTAR=("$@"); else DAFTAR=(); for u in "$HERE"/uji-*.sql; do DAFTAR+=("$(basename "$u")"); done; fi
GAGAL=0
for nama in "${DAFTAR[@]}"; do
  sed -E -e '/^\\i \/tmp\//d' -e '/-- \[hanya-saat-migrasi\]/,/-- \[\/hanya-saat-migrasi\]/d' "$HERE/$nama" > "$WORK/u.sql"
  HASIL="$("${P[@]}" -f "$WORK/u.sql" 2>&1 || true)"
  if printf '%s\n' "$HASIL" | grep -qE "UJI [0-9]+ LULUS"; then
    echo "$nama: LULUS di keadaan akhir ($(printf '%s\n' "$HASIL" | grep -c 'NOTICE:  ok') pemeriksaan)"
  else
    echo "$nama: TIDAK LULUS di keadaan akhir"
    printf '%s\n' "$HASIL" | grep -iE "error|harapan|gagal" | head -4
    GAGAL=1
  fi
done
exit "$GAGAL"
