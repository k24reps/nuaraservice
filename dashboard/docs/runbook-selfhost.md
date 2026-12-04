# Runbook: Supabase self-host untuk Nuara Dashboard

> Status: DRAF, belum pernah dijalankan di VPS Nuara. Disusun 2026-12-03 dari tiga sumber: kode repo ini (migrasi 0001 s.d. 0118, tiga Edge Function, `vercel.json`), catatan self-host FixMaster (berjalan sejak 24 Sep 2026, di VPS Linux sejak 27 Sep), dan compose resmi `self-hosted/v0.8.6` (30 Nov 2026) yang dibaca langsung dari GitHub.
>
> Dokumen ini belum mengubah PRD, TRD, atau IPD. PRD bagian "Di Luar Scope" masih mencatat self-host sebagai rencana setelah rilis, dan IPD L-44 dan L-57 masih menulis Supabase cloud. Bila jalur ini dipilih untuk rilis, sinkronkan lewat `/vibe-docs update` (lihat bagian 13).

## 1. Bisa atau tidak

Bisa. Supabase open source dan punya Docker Compose resmi. Aplikasi ini hanya memakai Postgres, Auth, REST, Realtime, Storage, dan Edge Function, semuanya ada di stack itu. FixMaster sudah membuktikan jalurnya di VPS Ubuntu 24.04 (2 vCPU, 4 GB RAM, 60 GB disk, sekitar Rp 90.000 per bulan).

Yang berubah dibanding rencana cloud di IPD:

| Hal | Supabase cloud (rencana IPD) | Self-host |
|---|---|---|
| Migrasi | `supabase link` + `supabase db push` | skrip `psql` di bagian 6 |
| Edge Function | `supabase functions deploy` | salin berkas ke `volumes/functions/` |
| Secret function | `supabase secrets set` | berkas `.env` + override compose |
| Kunci API | dari dashboard Supabase | dibuat skrip resmi saat pasang |
| Backup harian | tidak ada di paket gratis | tidak ada; backup sendiri (bagian 11) |
| Pembaruan, keamanan, uptime, disk | ditanggung Supabase | ditanggung Pemilik |
| Proyek dijeda 7 hari tanpa aktivitas | ya (paket gratis) | tidak ada |

Harga kebebasan itu: server mati berarti aplikasi mati. Pada 26 sampai 27 Sep 2026 FixMaster mati karena laptop rumah mati saat Pemilik di luar kota, dan baru ketahuan saat dibuka. Karena itu bagian 11 (backup di luar server) dan pemantau uptime bukan opsional.

## 2. Asumsi dan keputusan yang perlu dikonfirmasi

| # | Asumsi | Alasan |
|---|---|---|
| 1 | Server = VPS Ubuntu 24.04 dengan IP publik, minimal 2 vCPU, 4 GB RAM, 60 GB disk | Stack penuh memakai sekitar 1,2 GiB RAM saat jalan; VPS 2 GB ditolak FixMaster karena restore dan start pertama kurang lega |
| 2 | Server TERPISAH dari FixMaster: folder, `.env`, kunci JWT, dan database sendiri | CLAUDE.md butir 13: migrasi dan tes tidak pernah menyentuh proyek FixMaster |
| 3 | API di `api.nuaraservice.my.id`; `app.` dan `lacak.` tetap di Vercel | Sesuai TRD bagian 6, hanya backend yang pindah |
| 4 | Email lewat SMTP sungguhan (Resend atau Brevo) dan konfirmasi email WAJIB aktif | Lihat peringatan di bawah |
| 5 | Salinan backup disimpan di luar VPS (Google Drive lewat rclone) | VPS tanpa backup luar = satu kerusakan disk menghapus semuanya |

Peringatan konfirmasi email. FixMaster mematikan konfirmasi (`ENABLE_EMAIL_AUTOCONFIRM=true`) karena belum punya SMTP. Jangan ditiru di Nuara. `claim_invite()` (migrasi 0008) menautkan staf ke toko dengan mencocokkan alamat email undangan, dan tidak memeriksa apakah email itu terkonfirmasi. Bila konfirmasi mati, siapa pun yang tahu alamat email staf yang diundang bisa mendaftar lebih dulu dengan alamat itu dan mengambil keanggotaannya. Konfirmasi email di Auth adalah satu-satunya bukti bahwa pendaftar memiliki alamat itu.

Bila yang dimaksud "komputer saya" adalah PC di rumah, bukan VPS, lihat lampiran A. Pilihan itu berisiko lebih besar.

Bila servernya VPS Windows, ikuti `runbook-selfhost-windows.md` (pelengkap dokumen ini; Supabase jalan di Ubuntu dalam WSL2).

## 3. Peta tahap

| Tahap | Hasil | Pelaksana |
|---|---|---|
| 0 | VPS, domain, SMTP, dan tempat backup tersedia | Pemilik |
| 1 | VPS aman: SSH kunci, firewall, swap, zona waktu | Pemilik (dipandu) |
| 2 | Stack Supabase v0.8.6 terpasang dengan kunci baru | Pemilik (dipandu) |
| 3 | Konfigurasi Nuara: URL, email, override, proxy HTTPS | Pemilik (dipandu) |
| 4 | Stack jalan, HTTPS aktif, hanya 80 dan 443 terbuka | Pemilik (dipandu) |
| 5 | Migrasi 0001 s.d. 0118 terpasang | Pemilik (dipandu) |
| 6 | Vault, Edge Function, dan cron backup jalan | Pemilik (dipandu) |
| 7 | Tes integrasi dan simulasi lolos di stack uji | Pemilik + agen |
| 8 | Stack uji dibuang, stack produksi dipasang ulang dengan kunci baru | Pemilik (dipandu) |
| 9 | Frontend Vercel mengarah ke API baru | Pemilik + agen |
| 10 | Pemilik mendaftar, mengisi Pengaturan, mengundang staf | Pemilik |
| 11 | Backup di luar VPS, uji pulih, pemantau uptime | Pemilik (dipandu) |
| 12 | Uji reboot, satu tiket nyata, tanggal mulai, matikan FixMaster | Pemilik |

Tahap 7 dan 8 sengaja dipisah: tes integrasi membuat dan menghapus toko serta pengguna di database, dan Nuara hanya boleh punya satu toko (migrasi 0105, `single_shop`). Tes tidak boleh jalan di database yang sudah berisi toko Pemilik. Karena itu tes dijalankan di stack awal sebelum Pemilik mendaftar, lalu stack itu dibuang dan diganti stack baru dengan kunci baru (kunci yang dipakai tes ikut hangus).

## 4. Tahap 0: persiapan (Pemilik)

1. Sewa VPS Ubuntu 24.04 (Jakarta atau Singapura). Catat IP publik. Pasang kunci SSH saat membuat server; jangan pakai login password.
2. Di tempat DNS `nuaraservice.my.id` dikelola, tambah rekaman `A`: nama `api`, nilai IP VPS, TTL rendah. Rekaman `app` dan `lacak` ditambah di tahap 9 sesuai nilai yang ditampilkan Vercel.
3. Daftar penyedia SMTP. Pilihan yang dipakai FixMaster: Resend (`smtp.resend.com`, port 465, user `resend`, password = API key). Verifikasi domain `nuaraservice.my.id` di sana (Resend memberi rekaman DNS yang harus ditambahkan). Satu kunci yang sama dipakai untuk email Auth dan email backup mingguan.
4. Siapkan tempat backup: akun Google Drive (rclone) atau penyimpanan lain yang didukung rclone.
5. Siapkan pengelola password. Semua nilai rahasia di bawah (isi `.env`, password arsip backup) disimpan di sana, bukan di chat atau tangkapan layar.

Cek DNS sebelum lanjut:

```bash
dig +short api.nuaraservice.my.id   # harus mencetak IP VPS
```

## 5. Tahap 1 sampai 6: pasang di VPS

### Tahap 1: siapkan VPS

Masuk, lalu jadi root:

```bash
ssh ubuntu@IP_VPS
sudo -i
```

Zona waktu, paket dasar, swap, batas ukuran log Docker:

```bash
timedatectl set-timezone Asia/Jakarta
apt-get update && apt-get install -y ufw git curl openssl jq 7zip rclone dnsutils

# Swap 2 GB sebagai cadangan saat lonjakan RAM
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/90-nuara.conf && sysctl -q -p /etc/sysctl.d/90-nuara.conf

# Batasi log Docker (dibaca saat Docker dipasang di tahap 2)
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
JSON
```

Firewall. Buka dulu tab SSH kedua dan pastikan login dengan kunci berhasil sebelum mematikan login password:

```bash
SSH_PORT="$(sshd -T | awk '$1=="port"{print $2; exit}')"
ufw allow "${SSH_PORT}/tcp"; ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 443/udp
ufw --force enable

printf 'PasswordAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/00-nuara.conf
sshd -t && systemctl reload ssh
```

Catatan: Docker melompati `ufw` untuk port yang dipublikasikan kontainer. Karena itu tahap 3 memastikan hanya Caddy (80 dan 443) yang dipublikasikan. Jangan mengandalkan `ufw` saja.

### Tahap 2: pasang Supabase resmi v0.8.6

Rilis ini (30 Nov 2026) memuat perbaikan keamanan untuk Logflare, Supavisor, dan nginx serta perbaikan pendaftaran Auth; pembaruan dianjurkan oleh changelog resminya. Skrip pemasang resmi memasang Docker, mengambil folder `docker/` dari tag, dan membuat kunci baru.

```bash
mkdir -p /opt/nuara && cd /opt/nuara
curl -fsSL https://raw.githubusercontent.com/supabase/supabase/self-hosted/v0.8.6/docker/setup.sh -o setup.sh
less setup.sh        # baca dulu sebelum dijalankan
sh setup.sh --ref self-hosted/v0.8.6 --project-dir supabase
```

Saat ditanya:

| Pertanyaan | Isi |
|---|---|
| SUPABASE_PUBLIC_URL | `https://api.nuaraservice.my.id` |
| SITE_URL | `https://app.nuaraservice.my.id` |
| PROXY_DOMAIN | `api.nuaraservice.my.id` |

Skrip menulis semua rahasia ke `.env`. Jangan menyalin keluarannya ke mana pun. Periksa bahwa tidak ada nilai contoh yang tersisa (perintah ini tidak mencetak rahasia):

```bash
cd /opt/nuara/supabase && chmod 600 .env
for k in JWT_SECRET ANON_KEY SERVICE_ROLE_KEY POSTGRES_PASSWORD DASHBOARD_PASSWORD VAULT_ENC_KEY SECRET_KEY_BASE; do
  [ "$(grep "^$k=" .env)" != "$(grep "^$k=" .env.example)" ] && echo "ok $k" || echo "MASIH CONTOH: $k"
done
```

Semua baris harus `ok`. Lalu simpan salinan `.env` ke pengelola password. Tanpa `VAULT_ENC_KEY` dan `JWT_SECRET` yang sama, database hasil backup tidak bisa dipulihkan penuh.

### Tahap 3: konfigurasi Nuara

Semua kustomisasi disimpan di `/opt/nuara/config/` supaya tahap 8 bisa mengulangnya dengan menyalin berkas.

Override compose. Isinya: password minimal 8 karakter (L-44), rahasia backup untuk Edge Function, dan menutup port Supavisor (aplikasi tidak memakainya; PostgREST langsung ke database):

```bash
mkdir -p /opt/nuara/config
cat > /opt/nuara/config/docker-compose.nuara.yml <<'YML'
# Tambahan khusus Nuara di atas compose resmi Supabase. Berkas terpisah supaya
# pembaruan rilis Supabase tidak menimpanya.
services:
  auth:
    environment:
      GOTRUE_PASSWORD_MIN_LENGTH: "8"
  functions:
    environment:
      # Dicocokkan dengan header x-cron-secret yang dikirim run_auto_backup() (0052)
      # dan run_backup_email() (0085). Nilai sama ada di Vault: backup_cron_secret.
      BACKUP_CRON_SECRET: ${BACKUP_CRON_SECRET}
      RESEND_API_KEY: ${RESEND_API_KEY:-}
      MAIL_FROM: ${MAIL_FROM:-}
      MAIL_REPLY_TO: ${MAIL_REPLY_TO:-}
  supavisor:
    ports: !reset []
YML
```

Proxy HTTPS. Caddy bawaan Supabase mengurus sertifikat Let's Encrypt otomatis. Berkas bawaannya membuka Studio (dengan basic auth), `/graphql/v1`, `/mcp`, dan `/sso/*` ke internet. Nuara tidak memerlukan itu, jadi daftar jalur dipersempit ke lima yang dipakai aplikasi:

```bash
cat > /opt/nuara/config/Caddyfile <<'CADDY'
{$PROXY_DOMAIN} {
    @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/*
    handle @api {
        reverse_proxy api-gw:8000
    }
    handle {
        respond "Tidak ditemukan" 404
    }
    header -Server
}
CADDY
```

Pasang berkas, aktifkan override, lalu set nilai `.env`:

```bash
cd /opt/nuara/supabase
cp /opt/nuara/config/docker-compose.nuara.yml .
cp /opt/nuara/config/Caddyfile volumes/proxy/caddy/Caddyfile
sh run.sh config add caddy
sh run.sh config add nuara
sh run.sh config        # harus memuat docker-compose.yml, caddy, nuara

setenv() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
setenv SUPABASE_PUBLIC_URL        https://api.nuaraservice.my.id
setenv API_EXTERNAL_URL           https://api.nuaraservice.my.id/auth/v1
setenv SITE_URL                   https://app.nuaraservice.my.id
setenv ADDITIONAL_REDIRECT_URLS   'https://app.nuaraservice.my.id/**'
setenv PROXY_DOMAIN               api.nuaraservice.my.id
setenv DISABLE_SIGNUP             false
setenv ENABLE_EMAIL_SIGNUP        true
setenv ENABLE_EMAIL_AUTOCONFIRM   false
setenv ENABLE_PHONE_SIGNUP        false
setenv ENABLE_PHONE_AUTOCONFIRM   false
setenv ENABLE_ANONYMOUS_USERS     false
setenv SMTP_HOST                  smtp.resend.com
setenv SMTP_PORT                  465
setenv SMTP_USER                  resend
setenv SMTP_ADMIN_EMAIL           noreply@nuaraservice.my.id
setenv SMTP_SENDER_NAME           'Nuara Service'
echo "BACKUP_CRON_SECRET=$(openssl rand -hex 32)" >> .env
echo 'MAIL_FROM="Nuara Service <noreply@nuaraservice.my.id>"' >> .env
echo 'RESEND_API_KEY=' >> .env
nano .env     # isi SMTP_PASS dan RESEND_API_KEY dengan API key Resend (hindari sed untuk rahasia: karakter khusus bisa merusaknya)
```

Pendaftaran tetap aktif (`DISABLE_SIGNUP=false`) karena staf bergabung dengan mendaftar memakai email undangan. Tanpa undangan, pendaftar baru berhenti di wizard karena toko sudah ada.

### Tahap 4: nyalakan stack dan periksa

```bash
cd /opt/nuara/supabase
sh run.sh pull          # unduhan image sekitar 2 GB, bisa belasan menit
sh run.sh start         # docker compose up -d --wait
sh run.sh status
```

Start pertama bisa melewati batas waktu karena storage atau meta lambat naik (terjadi di FixMaster). Bila `--wait` gagal tanpa galat jelas, jalankan `sh run.sh start` sekali lagi. Semua layanan harus `healthy`.

Periksa dari VPS dan dari luar:

```bash
ANON="$(grep '^ANON_KEY=' .env | cut -d= -f2-)"
curl -s -o /dev/null -w 'auth health: %{http_code}\n' -H "apikey: $ANON" https://api.nuaraservice.my.id/auth/v1/health   # 200
for p in / /mcp /graphql/v1 /pg/; do curl -s -o /dev/null -w "$p -> %{http_code}\n" https://api.nuaraservice.my.id$p; done   # semuanya 404
docker ps --format '{{.Names}}  {{.Ports}}' | grep -E '0\.0\.0\.0|:::'   # hanya supabase-caddy (80 dan 443)
```

Dari komputer lain (bukan VPS), port database harus tertutup:

```bash
nc -zv -w 3 IP_VPS 5432; nc -zv -w 3 IP_VPS 6543; nc -zv -w 3 IP_VPS 8000   # ketiganya gagal terhubung
```

Bila Caddy gagal mengambil sertifikat: pastikan `dig +short api.nuaraservice.my.id` menunjuk IP VPS, port 80 dan 443 terbuka di firewall penyedia VPS (bukan hanya `ufw`), lalu `sh run.sh logs caddy`.

### Tahap 5: terapkan migrasi 0001 sampai 0118

Dari PC yang menyimpan repo, kirim folder `supabase` (migrasi dan Edge Function):

```bash
rsync -av dashboard/supabase/ ubuntu@IP_VPS:~/app-supabase/
```

Di VPS (sebagai root):

```bash
mv /home/ubuntu/app-supabase /opt/nuara/app-supabase
```

Pastikan ekstensi yang dibutuhkan migrasi 0052, 0085, dan 0094 ada. Dibuat sebagai `supabase_admin` (superuser) supaya tidak bergantung pada hak role `postgres`:

```bash
docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
  -c "create extension if not exists pg_cron; create extension if not exists pg_net;" \
  -c "select extname from pg_extension where extname in ('pg_cron','pg_net','pgcrypto','supabase_vault') order by 1;"
```

Bila `supabase_vault` tidak muncul di daftar, jalankan `create extension if not exists supabase_vault cascade;` dengan cara yang sama. (`pgcrypto` dibuat oleh migrasi 0001.)

Skrip penerap. Ia mencatat tiap migrasi yang berhasil di tabel `ops.migrasi` (skema `ops` tidak terbuka lewat API), melewati yang sudah tercatat, dan berhenti di kegagalan pertama. Tiap migrasi berjalan dalam satu transaksi (`-1`), sama seperti `scripts/simulasi/jalankan-akhir.sh`:

```bash
cat > /opt/nuara/terapkan-migrasi.sh <<'SH'
#!/usr/bin/env bash
# Terapkan migrasi Nuara berurutan ke database self-host. Aman diulang.
set -u
DIR="${1:-/opt/nuara/app-supabase/migrations}"
PSQL=(docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -c "create schema if not exists ops; create table if not exists ops.migrasi (nama text primary key, diterapkan timestamptz not null default now());" || exit 1
for f in "$DIR"/0*.sql; do
  n="$(basename "$f")"
  [ "$("${PSQL[@]}" -At -c "select 1 from ops.migrasi where nama = '$n'")" = 1 ] && continue
  echo "==> $n"
  { cat "$f"; printf "\ninsert into ops.migrasi (nama) values ('%s');\n" "$n"; } | "${PSQL[@]}" -1 -f - \
    || { echo "GAGAL di $n. Berhenti."; exit 1; }
done
echo "Selesai. Terakhir: $("${PSQL[@]}" -At -c 'select max(nama) from ops.migrasi')"
SH
chmod +x /opt/nuara/terapkan-migrasi.sh
/opt/nuara/terapkan-migrasi.sh
```

Bila gagal di `0014_storage_logo_bucket.sql` atau `0051_auto_backup_storage.sql` dengan pesan `must be owner of table objects`, tabel `storage.objects` dimiliki role lain. Terapkan dua berkas itu sebagai `supabase_admin`, catat, lalu jalankan skrip lagi:

```bash
cd /opt/nuara/app-supabase/migrations
for n in 0014_storage_logo_bucket.sql 0051_auto_backup_storage.sql; do
  { cat "$n"; printf "\ninsert into ops.migrasi (nama) values ('%s') on conflict do nothing;\n" "$n"; } \
    | docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -1 -f -
done
```

Pemeriksaan sesudahnya:

```bash
docker exec -i supabase-db psql -U postgres -d postgres <<'SQL'
select count(*) as migrasi_terpasang from ops.migrasi;                                  -- 118
select jobname, schedule from cron.job order by 1;                                      -- 3 baris: auto-backup, backup-email, purge-service-secrets
select count(*) as policy_storage from pg_policies where schemaname = 'storage';        -- 7
select id, public from storage.buckets order by 1;                                      -- org-backups f, org-logos t
select has_function_privilege('anon', 'fm_log(uuid,text,text,text,text,jsonb,uuid)', 'execute') as anon_fm_log;   -- f
select has_function_privilege('anon', 'track_service(uuid,text)', 'execute') as anon_track_service;               -- f
notify pgrst, 'reload schema';
SQL
```

Tiga job cron yang tersisa adalah job FixMaster dengan nama awalan `fixmaster-` (nama tidak diganti di migrasi; jadwalnya `0 18 * * *` untuk backup harian, `0 0 * * 1` untuk email mingguan, `15 18 * * *` untuk pembersihan kode layar). Job demo 0102 sudah dicabut oleh 0105.

### Tahap 6: Vault, Edge Function, backup otomatis

Rahasia Vault dibaca job cron untuk memanggil Edge Function. `project_url` harus alamat gateway DILIHAT DARI kontainer database, bukan domain publik:

```bash
cd /opt/nuara/supabase
SECRET="$(grep '^BACKUP_CRON_SECRET=' .env | cut -d= -f2-)"
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v s="$SECRET" <<'SQL'
select vault.create_secret('http://api-gw:8000', 'project_url', 'Gateway self-host, dilihat dari kontainer db');
select vault.create_secret(:'s', 'backup_cron_secret', 'Dicocokkan dengan BACKUP_CRON_SECRET di layanan functions');
SQL
docker exec -i supabase-db psql -U postgres -d postgres -c "select name from vault.decrypted_secrets order by 1;"   # 2 baris
```

Bila `vault.create_secret` ditolak karena hak akses, ulangi dengan `-U supabase_admin`.

Salin Edge Function. Ketiganya (`health`, `auto-backup`, `backup-email`) sudah `verify_jwt = false` di `config.toml` dan memeriksa rahasia sendiri, jadi cocok dengan saklar global `FUNCTIONS_VERIFY_JWT=false` self-host:

```bash
cd /opt/nuara
cp -r app-supabase/functions/_shared supabase/volumes/functions/
for f in health auto-backup backup-email; do cp -r app-supabase/functions/$f supabase/volumes/functions/; done
cd supabase && sh run.sh recreate functions
sleep 15
curl -s https://api.nuaraservice.my.id/functions/v1/health        # memuat "db":"up"
```

Uji rantai backup otomatis (cron, Vault, pg_net, function, storage):

```bash
docker exec -i supabase-db psql -U postgres -d postgres -c "select run_auto_backup();"
sleep 5
docker exec -i supabase-db psql -U postgres -d postgres -c "select status_code, left(content::text, 120) from net._http_response order by id desc limit 1;"   # 200
```

Function mengimpor `supabase-js` dari `esm.sh`, jadi VPS harus bisa keluar ke internet. Bila 200 tidak muncul, lihat `sh run.sh logs functions`.

## 6. Tahap 7: uji lengkap di stack awal (sebelum Pemilik mendaftar)

Dari PC yang menyimpan repo, di folder `dashboard/`. Ambil kunci dari VPS dengan `sh run.sh secrets` (jalankan di terminal, jangan tempel ke chat), lalu buat `dashboard/.env.test.local` (berkas `*.local` sudah di-gitignore):

```
VITE_SUPABASE_URL=https://api.nuaraservice.my.id
VITE_SUPABASE_ANON_KEY=<ANON_KEY>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
```

```bash
npm ci
npm run test:integration           # tier1 sampai tier3y; semua harus lolos
bash scripts/simulasi/jalankan-akhir.sh   # 13/13 uji keadaan akhir (butuh PostgreSQL 16 lokal)
```

Catatan: `track_service_by_code` dibatasi 30 permintaan per menit per IP (0100), dan semua tes berjalan dari satu IP; tier3h sengaja menghabiskan jatahnya. Pembantu `resetTrackRateLimit` di `tests/integration/helpers.ts` mengosongkan jatah itu di awal berkas yang memanggilnya, jadi satu `npm run test:integration` penuh lulus (26 berkas, 241 tes pada 4 Des 2026). Bila tes lacak gagal dengan `rate_limited` setelah tes baru ditambahkan yang memanggil RPC itu, panggil pembantu yang sama di awal berkasnya.

Ini memenuhi syarat "Selesai jika" L-44 untuk tes integrasi, termasuk `tier3m` sampai `tier3y` yang membuktikan bagian server L-71b sampai L-83.

Bila ada tes gagal karena konfirmasi email atau batas laju email, catat apa adanya. Jangan mematikan konfirmasi email demi meloloskan tes; sesuaikan tesnya (dan catat di IPD) bila tes memang menganggap konfirmasi mati.

Gladi opsional di stack yang sama: jalankan `npm run dev` dengan `.env.local` yang menunjuk ke API ini, daftar sebagai Pemilik, selesaikan wizard, undang satu akun uji, uji "Lupa password", dan buat satu tiket. Semuanya dibuang di tahap 8.

## 7. Tahap 8: buang stack uji, pasang produksi

Kunci yang dipakai tes dan gladi ikut dibuang. Data uji juga hilang.

```bash
cd /opt/nuara/supabase
docker compose down -v --remove-orphans     # hapus kontainer dan volume bernama
cd /opt/nuara && rm -rf supabase            # hapus .env uji, data Postgres, berkas storage uji
```

Ulangi tahap 2 sampai 6 persis (image sudah ada di cache, jadi jauh lebih cepat; berkas di `/opt/nuara/config/` tinggal disalin). Hasilnya `.env` baru dengan kunci baru. Simpan salinan `.env` baru di pengelola password. Jangan menjalankan `npm run test:integration` lagi ke stack ini.

Catatan: `down -v` ikut menghapus volume sertifikat Caddy, jadi sertifikat diminta ulang. Let's Encrypt membatasi penerbitan ulang untuk domain yang sama (sekitar 5 per minggu), jadi jangan mengulang tahap ini berkali-kali dalam sehari.

## 8. Tahap 9: frontend (Vercel)

1. Ubah CSP di `dashboard/vercel.json`. Nilai sekarang membatasi `connect-src` ke `*.supabase.co`, sehingga browser memblokir panggilan ke `api.nuaraservice.my.id`. Tambahkan `https://api.nuaraservice.my.id wss://api.nuaraservice.my.id`:

   ```
   connect-src 'self' https://api.nuaraservice.my.id wss://api.nuaraservice.my.id https://*.sentry.io https://*.ingest.sentry.io;
   ```

   Gejalanya bila terlewat (terjadi di FixMaster): login gagal "Gagal terhubung" padahal server sehat dan alamat yang sama terbuka normal di address bar. Aturan `Cache-Control: no-store` untuk halaman HTML sudah ada di `vercel.json` ini, jadi perubahan header sampai ke browser. Lakukan lewat commit di repo (agen bisa menyiapkan perubahannya).
2. Di Vercel, buat proyek kedua dari repo yang sama dengan Root Directory `dashboard/`. Env Production:

   | Nama | Nilai |
   |---|---|
   | `VITE_SUPABASE_URL` | `https://api.nuaraservice.my.id` |
   | `VITE_SUPABASE_ANON_KEY` | `ANON_KEY` stack produksi |
   | `VITE_TRACK_ORIGIN` | `https://lacak.nuaraservice.my.id` |

   Biarkan env Preview TANPA Supabase: build pratinjau berjalan di mode lokal dan tidak mungkin menyentuh data toko. `SERVICE_ROLE_KEY` tidak pernah dipasang di Vercel.
3. Tambahkan domain `app.nuaraservice.my.id` dan `lacak.nuaraservice.my.id` ke proyek itu, lalu tambah rekaman DNS yang diminta Vercel.
4. Uji dari konteks halaman, bukan dari address bar atau curl: buka `https://app.nuaraservice.my.id`, buka konsol browser, jalankan:

   ```js
   fetch('https://api.nuaraservice.my.id/auth/v1/health', { headers: { apikey: '<ANON_KEY>' } }).then(r => r.status)   // 200
   ```

## 9. Tahap 10: Pemilik pertama (Pemilik sendiri)

Pendaftar pertama menjadi Pemilik, jadi Pemilik mendaftar sebelum alamat aplikasi dibagikan ke siapa pun.

1. Buka `https://app.nuaraservice.my.id`, daftar dengan email Pemilik. Email konfirmasi harus tiba lewat SMTP. Klik tautannya, masuk, lalu selesaikan wizard: nama toko "Nuara Service", inisial `NS`.
2. Bukti toko kedua ditolak (`single_shop`): daftar dengan email lain, coba wizard, harus ditolak. Hapus akun uji itu di VPS:

   ```bash
   docker exec -i supabase-db psql -U postgres -d postgres -c "delete from auth.users where email = 'akun-uji@contoh.com';"
   ```
3. Pemilik mengisi Pengaturan (K-05): akun kas dan saldo awal, garansi jasa dan sparepart, S&K, link ulasan Google, titik lokasi workshop, toleransi terlambat, ukuran printer. Nilai ini dari Pemilik, tidak dikarang.
4. Undang staf dari aplikasi. Tiap staf mendaftar dengan email yang diundang, mengonfirmasi email, lalu masuk.
5. Uji "Lupa password" sampai halaman `/reset-password` berhasil mengganti password. Template email Auth masih bawaan Inggris (K-04). Teks Indonesia ditulis di AFD dulu, lalu dipasang lewat `GOTRUE_MAILER_TEMPLATES_RECOVERY` dan sejenisnya; ini bisa menyusul setelah rilis.

Bukti L-44 yang masih perlu diperiksa langsung di database produksi: kueri `has_function_privilege` di tahap 5 (`anon` = false untuk `fm_log` dan `track_service`), `https://lacak.nuaraservice.my.id/<kode tiket uji>` membuka halaman lacak, `https://lacak.nuaraservice.my.id/masuk` menampilkan "link tidak aktif", dan QR nota tiket uji menunjuk host lacak.

## 10. Tahap 11: backup di luar VPS, uji pulih, pemantau

### Backup terjadwal

Skema database dibangun dari migrasi, jadi backup cukup memuat data, `.env`, dan konfigurasi. Rencana pulih di bawah memakai pola itu (migrasi dulu, lalu data), yang menghindari jebakan hak akses saat memulihkan dump penuh dengan `--no-privileges` (jebakan itu pernah menelan waktu di FixMaster).

Hubungkan rclone ke Google Drive. VPS tidak punya browser: jalankan `rclone authorize "drive"` di PC yang punya browser, lalu tempel hasilnya:

```bash
rclone config create gdrive drive scope=drive config_is_local=false
rclone config reconnect gdrive:
rclone lsd gdrive:        # harus tidak galat
mkdir -p /root/.config/nuara && umask 077 && printf '%s' 'PASSWORD_ARSIP_MIN_16_KARAKTER' > /root/.config/nuara/backup-pw
```

Password arsip juga dicatat di pengelola password. Arsip memuat `.env`, jadi arsip bocor ditambah password bocor berarti server hidup ikut terancam (JWT secret bisa memalsukan token).

```bash
cat > /opt/nuara/nuara-backup.sh <<'SH'
#!/usr/bin/env bash
# Backup Nuara ke luar VPS: dump database + .env + konfigurasi + berkas storage,
# dienkripsi 7-Zip AES-256 (nama berkas ikut terenkripsi), diunggah lewat rclone.
set -euo pipefail
ROOT=/opt/nuara/supabase
DEST="${DEST:-gdrive:nuara-backup}"
PW_FILE=/root/.config/nuara/backup-pw
KEEP="${KEEP:-28}"                       # 14 hari x 2 per hari
STAMP="$(date +%Y%m%d-%H%M)"
WORK="$(mktemp -d /tmp/nuara-backup-XXXX)"; trap 'rm -rf "$WORK"' EXIT
SEVENZ="$(command -v 7zz || command -v 7z)"
fail() { echo "$(date '+%F %T') GAGAL: $*"; echo "$(date '+%F %R') GAGAL: $*" | rclone rcat "$DEST/STATUS.txt" 2>/dev/null || true; exit 1; }

docker exec supabase-db pg_dump -U supabase_admin -d postgres -Fc -f /tmp/nuara.dump || fail "pg_dump"
docker cp supabase-db:/tmp/nuara.dump "$WORK/nuara.dump" >/dev/null
docker exec supabase-db rm -f /tmp/nuara.dump
[ "$(stat -c %s "$WORK/nuara.dump")" -ge 51200 ] || fail "dump terlalu kecil, mencurigakan"

items=("$WORK/nuara.dump" "$ROOT/.env" "$ROOT/docker-compose.nuara.yml" "$ROOT/volumes/proxy/caddy/Caddyfile" "$ROOT/volumes/functions")
[ -d "$ROOT/volumes/storage" ] && items+=("$ROOT/volumes/storage")
"$SEVENZ" a -t7z -mx=7 -mhe=on -p"$(cat "$PW_FILE")" "$WORK/nuara-$STAMP.7z" "${items[@]}" >/dev/null || fail "7-Zip"
"$SEVENZ" t -p"$(cat "$PW_FILE")" "$WORK/nuara-$STAMP.7z" >/dev/null || fail "uji arsip"
rclone copy "$WORK/nuara-$STAMP.7z" "$DEST/" || fail "unggah"

# Retensi: simpan KEEP arsip terbaru
mapfile -t files < <(rclone lsf "$DEST" --files-only --include 'nuara-*.7z' | sort -r)
for f in "${files[@]:$KEEP}"; do rclone deletefile "$DEST/$f"; done
msg="OK nuara-$STAMP.7z $(( $(stat -c %s "$WORK/nuara-$STAMP.7z") / 1024 )) KB"
echo "$(date '+%F %T') $msg"; echo "$(date '+%F %R') $msg" | rclone rcat "$DEST/STATUS.txt" || true
SH
chmod 700 /opt/nuara/nuara-backup.sh
/opt/nuara/nuara-backup.sh        # jalankan manual sekali; arsip harus muncul di Drive
echo '0 2,13 * * * root /opt/nuara/nuara-backup.sh >> /var/log/nuara-backup.log 2>&1' > /etc/cron.d/nuara-backup
```

Selain itu ada dua backup bawaan aplikasi: `auto-backup` harian ke bucket `org-backups` (di VPS yang sama, jadi bukan pengganti backup luar) dan email mingguan lewat Resend.

### Uji pulih (wajib lulus sebelum rilis)

Backup yang belum pernah dipulihkan belum bisa disebut backup. Uji di mesin atau direktori terpisah, bukan di stack produksi:

1. Buka arsip dengan password dari pengelola password (`7zz x nuara-*.7z`), tempatkan `.env` dan berkas konfigurasi di folder stack baru, lalu jalankan tahap 4 (stack kosong dengan `.env` yang sama, supaya `VAULT_ENC_KEY` dan kunci JWT sama).
2. Tahap 5 dan 6 dengan skrip `terapkan-migrasi.sh` (skema, policy, hak akses, dan cron datang dari migrasi). Vault dibuat ulang seperti tahap 6.
3. Pulihkan DATA saja, sebagai `supabase_admin`, satu perintah per kelompok tabel:

   ```bash
   docker cp nuara.dump supabase-db:/tmp/nuara.dump
   PR="docker exec -i supabase-db pg_restore -U supabase_admin -d postgres --data-only --disable-triggers --exit-on-error /tmp/nuara.dump"
   $PR -t auth.users -t auth.identities
   $PR -n public
   $PR -t storage.objects
   ```

   Salin juga isi `volumes/storage` dari arsip ke folder yang sama di stack baru. Jangan memulihkan `auth.sessions`, `auth.refresh_tokens`, `vault.secrets`, atau `storage.buckets` (bucket sudah dibuat migrasi; semua pengguna cukup login ulang).
4. Bandingkan jumlah baris tabel `public` utama (`services`, `customers`, `memberships`) dan `auth.users` dengan stack asli, lalu login dengan akun Pemilik.

Urutan pulih ini disusun dari pola yang terbukti di FixMaster tetapi belum pernah dijalankan untuk Nuara. Jadikan uji ini bagian dari kriteria rilis: bila ada langkah yang gagal, perbaiki runbook ini sebelum rilis, bukan sesudahnya.

### Pemantau uptime

Pemantau harus berada di luar VPS. Pakai UptimeRobot paket gratis: monitor Keyword ke `https://api.nuaraservice.my.id/functions/v1/health`, kata kunci `"db":"up"`, alarm bila kata kunci tidak ada, cek tiap 5 menit, notifikasi ke email dan HP. Arti balasan saat alarm: `522` atau tak terhubung berarti VPS mati atau Caddy berhenti; `502` berarti Caddy hidup tapi stack mati; `200` tanpa `"db":"up"` berarti database bermasalah.

## 11. Tahap 12: sebelum dipakai toko

1. Uji reboot: `sudo reboot`, lalu tanpa menyentuh apa pun, pastikan `sh run.sh status` semua `healthy` dan `/functions/v1/health` 200. Layanan compose berstatus `restart: unless-stopped` dan Docker aktif otomatis saat boot.
2. Uji satu tiket nyata dari Diterima sampai Diambil, termasuk cetak nota dan link lacak.
3. Hitung ulang satu Laporan bulanan dengan data nyata terhadap hitungan tangan (sisa dari L-45, F-12).
4. Uji printer asli (K-03).
5. Tentukan hari mulai dan tanggal berhenti memakai FixMaster, paling lama satu bulan (PRD 3, K-06).
6. Nuara mulai dari database kosong: impor data dari FixMaster tercatat di "Di Luar Scope" PRD.

Rutin sesudah rilis:

| Kapan | Apa |
|---|---|
| Harian | Pantau email alarm UptimeRobot; lihat `STATUS.txt` di folder backup (bisa dari HP) |
| Bulanan | Cek ruang disk (`df -h`), baca `CHANGELOG.md` rilis baru, lakukan backup manual dulu, lalu `sh update.sh --dry-run`, `sh update.sh`, `sh run.sh pull && sh run.sh recreate`, ulangi pemeriksaan tahap 4 dan 6 |
| Tiap 3 bulan | Uji pulih ulang dari arsip terbaru |

## 12. Bila ada yang salah

| Gejala | Penyebab yang paling mungkin | Tindakan |
|---|---|---|
| Login "Gagal terhubung" tapi `/auth/v1/health` 200 | CSP `connect-src` belum memuat `api.nuaraservice.my.id` | Tahap 9 butir 1, lalu muat ulang paksa (Ctrl+Shift+R) |
| Caddy tidak dapat sertifikat | DNS belum menunjuk VPS, atau port 80 tertutup di firewall penyedia | `dig`, buka port 80 dan 443, `sh run.sh logs caddy` |
| Email konfirmasi tidak tiba | SMTP salah atau domain belum terverifikasi di Resend | `sh run.sh logs auth`, periksa `SMTP_*` di `.env`, `sh run.sh recreate auth` |
| Migrasi gagal di 0014 atau 0051 | Kepemilikan `storage.objects` | Blok `supabase_admin` di tahap 5 |
| `run_auto_backup()` tidak menghasilkan 200 | Vault kosong, `BACKUP_CRON_SECRET` tidak sama, atau function belum disalin | Ulangi pemeriksaan tahap 6; `select name from vault.decrypted_secrets`; `sh run.sh logs functions` |
| `/functions/v1/...` 503 beberapa menit setelah start | Gateway menunggu function siap (diperbaiki di v0.8.6) | Tunggu dua menit; bila tetap, `sh run.sh logs functions` |
| Realtime mati (indikator tidak LIVE) | Proxy memutus WebSocket atau `/realtime/v1/*` tidak lolos | Periksa Caddyfile memuat `/realtime/v1/*`, `sh run.sh logs realtime` |
| Disk penuh | Log Docker atau backup lokal menumpuk | `docker system df`, `journalctl --vacuum-size=200M`; log Docker sudah dibatasi 10 MB x 3 |

Rem darurat: `sh run.sh stop` menghentikan seluruh stack tanpa menghapus data. Data baru hilang hanya oleh `docker compose down -v` dan `rm -rf volumes/db/data`; jangan menjalankan keduanya di produksi kecuali sengaja (tahap 8 hanya untuk stack uji).

## 13. Dokumen yang harus disinkronkan bila jalur ini dipilih

Lewat `/vibe-docs update` (perubahan scope, CLAUDE.md butir 2), bukan diam-diam:

- PRD bagian "Di Luar Scope": hapus butir self-host; ubah menjadi bagian dari rilis.
- TRD bagian 1 dan 6: Supabase self-host di VPS menggantikan "proyek Supabase milik Nuara, region Singapura"; perintah migrasi menjadi `terapkan-migrasi.sh`; daftar env tambah `BACKUP_CRON_SECRET`, `RESEND_API_KEY`, `MAIL_FROM`; risiko "paket gratis dijeda" diganti risiko operasi server.
- IPD L-44 dan L-57: tulis ulang "Kerjakan" dan "Selesai jika" mengikuti tahap di runbook ini. K-02 (IPv6) gugur. K-04 (template email) tetap.
- Vault teknis `docs/obsidian-vault/Self-Hosting.md`: catatan itu milik FixMaster; tulis catatan Nuara sendiri setelah deploy pertama berhasil.
- `docs/runbook-backup-recovery.md` masih menggambarkan backup Supabase cloud; sesuaikan.

## Lampiran A: bila servernya PC di rumah

Stack yang sama bisa jalan di PC Linux di rumah, tetapi tiga hal berbeda dan semuanya risiko:

- Tanpa IP publik tetap (atau di balik CGNAT), Caddy tidak bisa menerima koneksi. Jalan keluarnya Cloudflare Tunnel: butuh domain yang zonanya dikelola Cloudflare (nameserver diarahkan ke Cloudflare), `cloudflared` sebagai service, dan hostname `api.` menunjuk ke `http://localhost:8000` (pakai compose tanpa override `caddy`, port gateway diikat ke `127.0.0.1`). Studio, `/mcp`, dan `/graphql/v1` harus ditutup dengan aturan WAF, karena gateway melayani semuanya. Token tunnel adalah kredensial; jangan ditangkap layar.
- Listrik, tidur otomatis, dan pembaruan Windows yang restart sendiri mematikan server. Pengalaman FixMaster: laptop mati saat Pemilik di luar kota, aplikasi tak bisa diakses dan tak ada yang bisa menyalakannya. Server harus Linux atau, bila Windows, Docker Desktop (WSL2) dengan login otomatis, tanpa sleep, dan UPS.
- Koneksi internet rumah biasanya tidak simetris dan tanpa jaminan uptime.

Rekomendasi tetap VPS. Bila PC rumah dipakai, jadikan itu stack uji (tahap 7), bukan produksi.
