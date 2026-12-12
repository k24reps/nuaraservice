#!/usr/bin/env bash
# Uji alat penyesuaian data lama (L-104) di PostgreSQL lokal: dari Backup tiruan sampai SQL diterapkan.
#
#   bash scripts/simulasi/jalankan-data-lama.sh
#
# Alur: pasang semua migrasi + satu toko + data lama tiruan (data-lama-tiruan.sql) -> susun Backup tiruan
# dari basis itu -> usulan.mjs -> ekspor tabel baca-saja (ekspor-baca.sql) -> usulan.mjs --tabel, yang harus
# menghasilkan CSV dan SQL SAMA dengan jalur Backup -> sunting-tiruan.mjs (meniru Pemilik) -> buat-sql.mjs
# -> terapkan data-lama.sql dari jalur tabel
# -> periksa-data-lama.sql -> terapkan LAGI (harus tak mengubah apa pun) -> kontrol negatif: skrip yang
# disisipi UPDATE ke uang atau stok HARUS dibatalkan penjaga ringkasannya dan basis tetap sama.
# Basis uji dibuang sesudahnya; tidak menyentuh database mana pun selain klaster sementara ini.
# Dijalankan dari folder dashboard/. Keluar bukan 0 bila ada tahap yang gagal.
set -euo pipefail
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/scripts/simulasi"
ALAT="${ALAT:-$REPO/scripts/data-lama}"   # ALAT=<salinan> dipakai untuk menguji alat yang sengaja dirusak
WORK="$(mktemp -d)"
chmod 755 "$WORK"
PORT="${PORT:-55435}"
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
"${P[@]}" -f "$HERE/data-lama-tiruan.sql" >/dev/null
# Nama pelanggan ada di basis; ekspor baca-saja tidak boleh membawanya.
"${P[@]}" -c "update services set customer_name = 'Rahasia Pelanggan';"
echo "Basis siap (semua migrasi sampai $(basename "$(ls "$REPO"/supabase/migrations/0*.sql | tail -1)"), satu toko, data lama tiruan)."

GAGAL=0
gagal() { echo "GAGAL: $*"; GAGAL=1; }
HASIL_DIR="$WORK/hasil"

"${P[@]}" -At -f "$HERE/buat-backup-tiruan.sql" > "$WORK/backup.json"
node "$ALAT/usulan.mjs" "$WORK/backup.json" "$HASIL_DIR" > "$WORK/usulan.log" || { cat "$WORK/usulan.log"; gagal "usulan.mjs"; exit 1; }
sed -n 2,12p "$WORK/usulan.log"

# Tidak boleh ada data pribadi pelanggan di hasil usulan (nama dan nomor WA ada di Backup tiruan).
if grep -rqE "Rahasia Pelanggan|081200000000" "$HASIL_DIR"; then gagal "hasil usulan memuat nama atau nomor pelanggan"; else echo "Hasil usulan: tanpa nama atau nomor pelanggan: OK"; fi

# Jalur ekspor tabel baca-saja (sesi laptop): nama pelanggan sengaja ada di basis dan tidak boleh ikut ke ekspor.
TABEL_DIR="$WORK/tabel"
HASIL_TABEL="$WORK/hasil-tabel"
mkdir -p "$TABEL_DIR"
(cd "$TABEL_DIR" && "${P[@]}" -f "$ALAT/ekspor-baca.sql") || { gagal "ekspor-baca.sql"; exit 1; }
if grep -rqE "Rahasia Pelanggan|081200000000" "$TABEL_DIR"; then gagal "ekspor tabel memuat nama atau nomor pelanggan"; else echo "Ekspor tabel: tanpa nama atau nomor pelanggan: OK"; fi
node "$ALAT/usulan.mjs" --tabel "$TABEL_DIR" "$HASIL_TABEL" > "$WORK/usulan-tabel.log" || { cat "$WORK/usulan-tabel.log"; gagal "usulan.mjs --tabel"; exit 1; }
for b in usulan-tiket.csv usulan-pembelian-luar.csv lunas-rp0.csv barang-modal-nol.csv; do
  cmp -s "$HASIL_DIR/$b" "$HASIL_TABEL/$b" || gagal "jalur tabel dan jalur Backup menghasilkan $b yang berbeda"
done
[ "$GAGAL" -eq 0 ] && echo "Jalur tabel dan jalur Backup: empat CSV identik: OK"

node "$HERE/sunting-tiruan.mjs" "$HASIL_DIR" >/dev/null
node "$ALAT/buat-sql.mjs" "$WORK/backup.json" "$HASIL_DIR" >/dev/null || { gagal "buat-sql.mjs"; exit 1; }
cp "$HASIL_DIR"/usulan-tiket.csv "$HASIL_DIR"/usulan-pembelian-luar.csv "$HASIL_DIR"/lunas-rp0.csv "$HASIL_TABEL/"
node "$ALAT/buat-sql.mjs" --tabel "$TABEL_DIR" "$HASIL_TABEL" || { gagal "buat-sql.mjs --tabel"; exit 1; }
norm() { sed -E 's/[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z/<waktu>/g; /^-- (Dibuat|SHA-256)/d' "$1"; }
if diff <(norm "$HASIL_DIR/data-lama.sql") <(norm "$HASIL_TABEL/data-lama.sql") >/dev/null; then echo "SQL jalur tabel = SQL jalur Backup (selain waktu dan sidik jari): OK"; else gagal "SQL jalur tabel berbeda dari jalur Backup"; fi
grep -q "^-- SHA-256 ekspor tabel: [0-9a-f]\{64\}$" "$HASIL_TABEL/data-lama.sql" || gagal "kepala SQL jalur tabel tidak mencatat sidik jari ekspor tabel"
SQL="$HASIL_TABEL/data-lama.sql"

# Balapan: sesudah Backup diunduh dan sebelum SQL dijalankan, staf tetap memakai aplikasi. Skrip hanya boleh
# mengisi yang MASIH kosong, jadi tiga isian ini harus bertahan.
"${P[@]}" -c "update services set brand = 'Lenovo' where service_no = 'NS-1001';
update services set spareparts = jsonb_set(spareparts, '{1,partType}', '\"Layar\"') where service_no = 'NS-1002';
update services set history = history || '[{\"at\":\"2026-12-12T02:00:00Z\",\"status\":\"edit\",\"by\":\"\",\"byName\":\"Sari Dewi\",\"note\":\"Biaya final Rp 0: servis gratis dari aplikasi\",\"internal\":true,\"reason\":\"servis gratis dari aplikasi\"}]'::jsonb where service_no = 'NS-1009';"

# Keadaan sebelum diterapkan: salinan tabel untuk dibandingkan periksa-data-lama.sql.
"${P[@]}" -c "create table _uji_sebelum_services as table services; create table _uji_sebelum_inventory as table inventory_items; create table _uji_sebelum_expenses as table expenses; create table _uji_sebelum_wallets as table wallets;"
SEMUA="select md5(coalesce(string_agg(t, '|' order by t), '')) from (
  select (to_jsonb(s) - 'updated_at')::text t from services s
  union all select (to_jsonb(i) - 'updated_at')::text from inventory_items i
  union all select (to_jsonb(e) - 'updated_at')::text from expenses e
  union all select (to_jsonb(w) - 'updated_at')::text from wallets w) z"
H0="$("${P[@]}" -At -c "$SEMUA")"

if "${P[@]}" -f "$SQL" >"$WORK/terap1.log" 2>&1; then echo "Penerapan pertama: OK"; else cat "$WORK/terap1.log"; gagal "penerapan pertama"; exit 1; fi
H1="$("${P[@]}" -At -c "$SEMUA")"
[ "$H0" != "$H1" ] && echo "Basis berubah sesudah penerapan: OK" || gagal "penerapan pertama tidak mengubah apa pun"

HASIL="$("${P[@]}" -f "$HERE/periksa-data-lama.sql" 2>&1 || true)"
if printf '%s\n' "$HASIL" | grep -q "UJI DATA-LAMA LULUS"; then
  echo "periksa-data-lama.sql: LULUS ($(printf '%s\n' "$HASIL" | grep -c 'NOTICE:  ok') pemeriksaan)"
else
  printf '%s\n' "$HASIL" | grep -iE "error|gagal" | head -5; gagal "periksa-data-lama.sql"
fi

# Idempoten: diterapkan lagi, tidak ada yang berubah (tiket yang sudah terisi dilewati).
"${P[@]}" -f "$SQL" >/dev/null 2>&1 && echo "Penerapan kedua: OK" || gagal "penerapan kedua"
H2="$("${P[@]}" -At -c "$SEMUA")"
[ "$H1" = "$H2" ] && echo "Idempoten (penerapan kedua tidak mengubah apa pun): OK" || gagal "penerapan kedua mengubah basis"
HASIL="$("${P[@]}" -f "$HERE/periksa-data-lama.sql" 2>&1 || true)"
printf '%s\n' "$HASIL" | grep -q "UJI DATA-LAMA LULUS" || gagal "periksa-data-lama.sql sesudah penerapan kedua"

# Kontrol negatif: perubahan uang/stok yang disisipkan sebelum penjaga HARUS membatalkan seluruh transaksi.
negatif() {
  local nama="$1" sisip="$2"
  awk -v s="$sisip" '/^do \$\$/ && !d { print s; d=1 } { print }' "$SQL" > "$WORK/neg.sql"
  if "${P[@]}" -f "$WORK/neg.sql" >"$WORK/neg.log" 2>&1; then
    gagal "kontrol negatif '$nama': skrip lolos padahal mengubah uang/stok"
  elif ! grep -q "Penyesuaian dibatalkan" "$WORK/neg.log"; then
    cat "$WORK/neg.log"; gagal "kontrol negatif '$nama': gagal tetapi bukan oleh penjaga ringkasan"
  elif [ "$("${P[@]}" -At -c "$SEMUA")" != "$H2" ]; then
    gagal "kontrol negatif '$nama': basis berubah walau transaksi dibatalkan"
  else
    echo "Kontrol negatif '$nama': dibatalkan penjaga, basis utuh: OK"
  fi
}
negatif "stok barang berubah" "update inventory_items set stock = stock + 1 where sku = 'CS-1';"
negatif "modal barang berubah" "update inventory_items set cost_price = 99 where sku = 'CS-1';"
negatif "stok minimum berubah" "update inventory_items set min_stock = 5 where sku = 'CS-1';"
negatif "biaya final berubah" "update services set final_cost = 1 where service_no = 'NS-1008';"
negatif "uang muka berubah" "update services set down_payment = 1 where service_no = 'NS-1008';"
negatif "modal baris part berubah" "update services set spareparts = jsonb_set(spareparts, '{0,costPrice}', '1') where service_no = 'NS-1008';"
negatif "saldo akun kas berubah" "update wallets set balance = balance + 1;"
negatif "pengeluaran bertambah" "insert into expenses (org_id, date, amount) select id, '2026-12-12', 1 from organizations;"
negatif "keluhan tiket berubah" "update services set complaint = 'x' where service_no = 'NS-1008';"
negatif "riwayat tiket bertambah di luar skrip" "update services set history = history || '[{\"note\":\"x\"}]'::jsonb where service_no = 'NS-1011';"

[ "$GAGAL" -eq 0 ] && echo "UJI DATA-LAMA (simulasi PostgreSQL): LULUS" || echo "UJI DATA-LAMA (simulasi PostgreSQL): TIDAK LULUS"
exit "$GAGAL"
