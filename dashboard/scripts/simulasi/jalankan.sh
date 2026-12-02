#!/usr/bin/env bash
# Simulasi migrasi di PostgreSQL lokal, untuk saat proyek Supabase Nuara belum
# ada (L-44) atau saat staging tidak tersedia. Disalin dari skrip FixMaster
# (scripts/selfhost/simulasi) dan disesuaikan: Nuara hanya punya SATU toko
# (migrasi 0105), jadi basis uji = satu toko dengan beberapa staf, bukan dua toko.
#
# Membuat klaster sementara, memasang tiruan Supabase, menjalankan semua
# migrasi SEBELUM migrasi target, mengisi satu toko (satu-toko.sql), lalu
# menjalankan berkas uji. Jalur `\i /tmp/<migrasi>.sql` di berkas uji diarahkan
# ke repo, sehingga berkas uji yang sama bisa dijalankan di server sungguhan.
#
#   bash scripts/simulasi/jalankan.sh 0106_teknisi_role_hardening.sql scripts/simulasi/uji-0106.sql
#
# Dijalankan dari folder dashboard/. Butuh binari PostgreSQL 16 (PG_BIN, bawaan
# /usr/lib/postgresql/16/bin). pg_cron/pg_net tidak tersedia: barisnya dibuang
# dan fungsinya ditiru. Yang TIDAK teruji di sini: PostgREST, GoTrue, realtime,
# Edge Function, dan sematan tabel (`select=*,service_contacts(phone)`).
set -euo pipefail
TARGET="${1:?nama berkas migrasi target, mis. 0106_teknisi_role_hardening.sql}"
UJI="${2:?berkas uji, mis. scripts/simulasi/uji-0106.sql}"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/scripts/simulasi"
WORK="$(mktemp -d)"
chmod 755 "$WORK"
PORT="${PORT:-55433}"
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
  b="$(basename "$f")"
  [ "$b" \< "$TARGET" ] || break
  sed -E '/create extension if not exists (pg_cron|pg_net)/Id' "$f" > "$WORK/cur.sql"
  "${P[@]}" -1 -f "$WORK/cur.sql" >/dev/null 2>&1 || { echo "GAGAL di $b"; "${P[@]}" -1 -f "$WORK/cur.sql" 2>&1 | grep -i error | head -3; exit 1; }
done
"${P[@]}" -f "$HERE/satu-toko.sql" >/dev/null
echo "Basis data siap sampai sebelum $TARGET, dengan satu toko."
sed -E '/create extension if not exists (pg_cron|pg_net)/Id' "$REPO/supabase/migrations/$TARGET" > "$WORK/target.sql"
sed "s|\\\\i /tmp/$TARGET|\\\\i $WORK/target.sql|" "$UJI" > "$WORK/uji.sql"
HASIL="$("${P[@]}" -f "$WORK/uji.sql" 2>&1 || true)"
printf '%s\n' "$HASIL" | grep -iE "error|lulus|gagal|ok " || true
# Kode keluar bukan 0 bila uji tidak sampai ke baris LULUS atau migrasinya gagal diterapkan, supaya
# skrip ini bisa dipakai sebagai gerbang (L-83). Dulu selalu keluar 0 dan baris "Penerapan" hilang diam-diam.
GAGAL=0
printf '%s\n' "$HASIL" | grep -qE "UJI [0-9]+ LULUS" || { echo "GAGAL: uji $(basename "$UJI") tidak lulus"; GAGAL=1; }
for tahap in "Penerapan sungguhan" "Penerapan ulang"; do
  if "${P[@]}" -1 -f "$WORK/target.sql" >/dev/null 2>&1; then
    [ "$tahap" = "Penerapan ulang" ] && echo "$tahap $TARGET: OK (idempoten)" || echo "$tahap $TARGET: OK"
  else
    echo "GAGAL: $tahap $TARGET"; "${P[@]}" -1 -f "$WORK/target.sql" 2>&1 | grep -i error | head -3; GAGAL=1
  fi
done
exit "$GAGAL"
