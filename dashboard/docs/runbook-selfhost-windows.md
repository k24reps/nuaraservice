# Runbook: Supabase self-host di Windows (lewat WSL2)

> Status: DRAF, belum pernah dijalankan. Pelengkap `runbook-selfhost.md` (versi Ubuntu). Dokumen ini hanya memuat yang berbeda di Windows; untuk sisanya ikuti runbook Ubuntu per tahap.
>
> Target dokumen ini: laptop Windows 11 Pro di kantor Nuara, akses publik lewat Cloudflare Tunnel. Bagian "Windows 11" dan "Laptop kantor" di bagian 2 memuat syarat versi, edisi, dan perbedaannya dengan VPS. Bila kelak dipakai di VPS dengan IP publik, W5 punya alternatif Caddy (bagian 8b).
>
> Dasar penyusunan: dokumentasi Microsoft dan Docker lewat pencarian (daftar di bagian 12), catatan FixMaster tentang server Windows, dan kode repo ini. Halaman learn.microsoft.com tidak bisa dibuka langsung dari sesi penyusunan, jadi pengaturan WSL di luar yang tercantum di hasil pencarian (mis. `vmIdleTimeout`, `autostart=true`) tidak dipakai di sini.

## 1. Cara kerjanya

Image Supabase berbasis Linux. Di Windows, Linux dijalankan oleh WSL2 (mesin virtual ringan milik Windows), dan Docker Engine dipasang di dalam Ubuntu WSL2. Docker Desktop tidak dipakai (hanya cadangan, lihat bagian 2).

```
Internet --HTTPS--> Cloudflare --(tunnel, koneksi keluar dari laptop)--> cloudflared (service Windows)
   --> 127.0.0.1:8000 --(penerusan localhost WSL2)--> Docker di Ubuntu WSL2 --> stack Supabase
```

Rantai saat Windows menyala:

1. Windows boot. `cloudflared` (service Windows, start otomatis) langsung jalan dan menyambung ke Cloudflare. Ia proses Windows biasa, jadi tidak butuh sesi pengguna. Sampai WSL naik, Cloudflare menjawab 502.
2. Windows login otomatis sebagai pengguna `nuara` (Autologon).
3. Tugas "saat login" menjalankan `wsl.exe ... sleep infinity`. Itu menyalakan Ubuntu dan menjaganya tetap hidup.
4. systemd di Ubuntu menyalakan Docker dan cron. Kontainer Supabase berstatus `restart: unless-stopped`, jadi naik sendiri.

Distro WSL melekat pada pengguna yang memasangnya. Itu sebabnya WSL tidak dijalankan sebagai SYSTEM: SYSTEM tidak melihat distro milik `nuara`. Ini dugaan saya untuk kegagalan "return code 4294967295" yang dilaporkan di [diskusi WSL #14261](https://github.com/microsoft/WSL/discussions/14261); halaman itu sendiri tidak menyebut penyebabnya.

## 2. Dua titik rawan: uji sebelum memasang Supabase

| Titik rawan | Kenapa | Uji | Bila gagal |
|---|---|---|---|
| Virtualisasi | WSL2 butuh VT-x atau AMD-V. Laptop fisik: nyalakan di BIOS/UEFI (Task Manager harus menampilkan "Virtualization: Enabled"). VPS: harus diteruskan penyedia (nested virtualization); tanpa itu hanya WSL1 yang jalan, dan WSL1 tidak bisa menjalankan Docker | Tahap W2: `wsl --install -d Ubuntu-24.04` harus berhasil | Laptop: cek pengaturan BIOS. VPS: minta penyedia mengaktifkan nested virtualization, atau install ulang jadi Ubuntu (runbook utama) |
| WSL jalan sendiri setelah reboot tanpa ada yang login RDP | Tidak ada prosedur resmi Microsoft untuk ini di Windows Server. Diskusi #14261 (Windows Server 2025) belum terjawab dan tidak ada yang melaporkan berhasil | Tahap W3: reboot lalu cek tanpa login RDP | Coba tugas "saat startup" dengan password tersimpan (tidak terkonfirmasi, lihat W3). Bila tetap gagal, install ulang jadi Ubuntu |

Keduanya diuji di tahap W2 dan W3, SEBELUM Supabase dipasang, supaya kegagalan ketahuan saat belum ada yang dibangun.

Jujur soal ketahanan: jalur Windows lebih rapuh dari Ubuntu. Ada lapisan tambahan (Windows, WSL2, Autologon, Task Scheduler) yang bisa mati sendiri setelah pembaruan Windows. Kalau uji reboot tidak lulus dengan konsisten, jangan memaksakan; menginstal ulang VPS jadi Ubuntu lebih sedikit langkahnya.

### Windows 11: yang perlu diperhatikan

1. **Versi harus masih dalam masa layanan.** Windows 11 24H2 Home dan Pro berhenti menerima pembaruan pada 13 Okt 2026 ([BleepingComputer](https://www.bleepingcomputer.com/news/microsoft/microsoft-windows-11-24h2-home-and-pro-reached-end-of-support/)), jadi ISO lama yang dipasang ulang bisa langsung ketinggalan. Cek `winver`: harus 25H2 atau lebih baru. Bila masih 24H2, naikkan dulu lewat Windows Update sebelum langkah apa pun. Masa layanan 25H2 untuk Home dan Pro kira-kira sampai Okt 2027 (angka dari berita, bukan halaman lifecycle Microsoft; cek tanggal pastinya di Microsoft).
2. **Edisi harus Pro (atau Enterprise/Education).** Windows 11 Home tidak bisa menjadi host Remote Desktop, hanya klien ([Microsoft Q&A](https://learn.microsoft.com/en-us/answers/a/12753520)). Bila terpasang Home, naikkan ke Pro lebih dulu (Settings, System, Activation), atau siapkan akses jarak jauh lain; runbook ini mengandalkan RDP.
3. **Windows 11 hanya punya satu sesi interaktif.** RDP sebagai pengguna `nuara` mengambil alih sesi konsol yang sedang login otomatis; proses di dalamnya (termasuk penjaga WSL) tetap jalan. Dua aturan: tutup jendela RDP saja, JANGAN pilih Sign out atau Log off (itu menghentikan semua proses pengguna, termasuk WSL dan kontainer), dan jangan RDP dengan akun lain karena Windows akan memutus sesi konsol. Perilaku ini dari pengetahuan umum Windows, bukan hasil uji di VPS ini.
4. **Autologon: pakai akun lokal.** Bila `nuara` adalah akun Microsoft dan Windows Hello dipaksa, Autologon bisa gagal. Buat `nuara` sebagai akun lokal. Ini pengetahuan umum, belum diuji di VPS ini.
5. **Docker Desktop tetap cadangan, bukan jalur utama.** Docker Desktop mensyaratkan Windows 11 Pro/Enterprise/Education 23H2 (build 22631) atau lebih baru dengan WSL 2.1.5 atau lebih baru ([Docker](https://docs.docker.com/desktop/setup/install/windows-install/)), jadi Windows 11 yang sudah 25H2 memenuhinya. Runbook ini tetap memakai Docker Engine di Ubuntu WSL2 karena lebih sedikit lapisan. Docker Desktop dipakai hanya bila penjaga WSL di W3 tidak bisa dibuat lulus: jalur itu yang dipakai FixMaster (Docker Desktop "Start when you sign in", Autologon, `cloudflared` sebagai service). Bila dipakai, jalankan `docker compose` dari dalam Ubuntu WSL dengan berkas di disk Linux (`/opt/...`), bukan di `C:\`, supaya izin berkas dan akhir baris CRLF tidak bermasalah (keduanya pernah menggigit FixMaster).
6. **Jaringan WSL: mode NAT dulu.** Windows 11 22H2 ke atas punya mode "mirrored" (`networkingMode=mirrored` di bagian `[wsl2]` pada `.wslconfig`, [dokumentasi Microsoft](https://learn.microsoft.com/en-us/windows/wsl/networking)). Runbook ini memakai NAT dengan penerusan localhost, yang cukup untuk Caddy di Windows menembak `127.0.0.1:8000`. Mirrored hanya dicoba bila penerusan localhost di W5 tidak berfungsi; ada laporan pengguna soal antarmuka yang hilang dan kebijakan IPv6 yang memblokirnya.
7. **Pembaruan Windows bisa diatur lewat kebijakan** (edisi Pro): lihat W1.

### Laptop kantor: yang berbeda dari VPS

1. **Perangkat keras dan ISO.** Setahu saya, i5-7200U (generasi ke-7) tidak ada di daftar CPU resmi Windows 11 (belum saya verifikasi di halaman Microsoft). Bila benar, Windows 11 di sini dipasang dengan melewati syarat perangkat, dan Microsoft tidak menjamin pembaruan di perangkat seperti itu. Pastikan Windows Update benar-benar bisa memeriksa dan memasang pembaruan. Bila ISO-nya build modifikasi (mis. "Ghost Spectre", ditandai alat "Ghost Toolbox" di desktop), pasang ulang dengan ISO resmi Microsoft sebelum data produksi masuk.
2. **Daya.** Colok terus, matikan tidur, hibernasi, dan aksi tutup layar (W1). Baterai bertahan beberapa jam, bukan UPS. Listrik padam lama berarti server mati dan backup 02:00 terlewat. Cari opsi BIOS bertuliskan mirip "Restore on AC Power Loss" bila ada, supaya laptop menyala sendiri saat listrik kembali (banyak laptop tidak punya).
3. **Jaringan.** Pakai kabel LAN, bukan Wi-Fi. Wi-Fi laptop bisa putus saat hemat daya.
4. **Akses jarak jauh.** Pemilik memakai Chrome Remote Desktop, bukan RDP, jadi tidak ada port masuk yang perlu dibuka. Perilakunya terhadap login otomatis dan reboot belum diuji di sini; ikut diuji di UJI REBOOT #1 (W3).
5. **Fisik.** Laptop di kantor bisa disentuh siapa saja, dan sesi `nuara` selalu terbuka. Pakai tugas "Nuara Lock" di W3 supaya layar terkunci setelah login. Enkripsi disk (BitLocker) belum dibahas di sini.
6. **Tidak ada IP publik yang bisa diandalkan.** Karena itu jalur akses utamanya Cloudflare Tunnel (bagian 8), bukan Caddy dengan port 80 dan 443.

## 3. Tahap W0: periksa Windows

PowerShell sebagai Administrator:

```powershell
Get-ComputerInfo | Select-Object OsName, OsVersion, OsBuildNumber, CsTotalPhysicalMemory, CsNumberOfLogicalProcessors
(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').DisplayVersion
(Get-CimInstance Win32_ComputerSystem).HypervisorPresent
Get-PSDrive C | Select-Object Used, Free
```

Yang dicari:

| Hal | Syarat |
|---|---|
| Versi | Windows 11 25H2 atau lebih baru (baris `DisplayVersion` di atas, atau `winver`). 24H2 sudah tidak menerima pembaruan sejak 13 Okt 2026. Alternatif: Windows Server 2022 atau 2025; menurut [dokumentasi Microsoft](https://learn.microsoft.com/en-us/windows/wsl/install-on-server), `wsl --install` bekerja di keduanya. Server 2019 atau lebih lama: tidak ada WSL2 (laporan forum Docker) |
| Edisi | `OsName` harus memuat Pro (atau Enterprise/Education). Home tidak bisa menerima RDP |
| RAM | 8 GB atau lebih. Laptop Pemilik: 7,9 GB terbaca, Windows memakai sekitar 2,5 GB saat diam, jadi WSL2 dibatasi 4 GB di W2 |
| Disk bebas | Minimal 40 GB (file disk virtual WSL membesar dan tidak menyusut sendiri) |

Petunjuk awal virtualisasi: Task Manager, tab Performance, CPU. Baris "Virtualization" yang `Disabled` menandakan nested virtualization belum aktif. Bukti sebenarnya baru muncul di W2.

## 4. Tahap W1: siapkan Windows

PowerShell sebagai Administrator.

Zona waktu WIB (WSL mengikuti zona waktu Windows, jadi jadwal backup cron ikut WIB):

```powershell
tzutil /s "SE Asia Standard Time"
```

> [!NOTE]
> Di laptop Nuara, akun yang sudah ada bernama `AIO` dan dipakai sebagai pengguna server. Lewati pembuatan `nuara` di bawah dan baca setiap `nuara` di dokumen ini sebagai `AIO`. Syaratnya: akun lokal anggota Administrators, berpassword, dan password tidak kedaluwarsa. Periksa dan setel dengan:
>
> ```powershell
> whoami
> Get-LocalUser AIO | Select-Object Name, Enabled, PasswordRequired, PasswordExpires, PrincipalSource
> Get-LocalGroupMember Administrators
> Set-LocalUser -Name AIO -PasswordNeverExpires $true
> ```
>
> Bila `PasswordRequired` bernilai False, setel password dulu dengan `net user AIO *`. Bila `PrincipalSource` bukan Local (akun Microsoft), Autologon bisa gagal; buat akun lokal baru sesuai blok di bawah.

Pengguna khusus untuk server (anggota Administrators; distro WSL akan dimiliki pengguna ini). Password panjang, simpan di pengelola password, dan jangan kedaluwarsa karena Autologon akan gagal bila kedaluwarsa:

```powershell
net user nuara * /add
net localgroup Administrators nuara /add
Set-LocalUser -Name nuara -PasswordNeverExpires $true
```

Pengaturan daya laptop (jangan tidur, jangan hibernasi, tutup layar tidak melakukan apa-apa; layar boleh mati). Dari pengetahuan umum `powercfg`, belum diuji di laptop ini; sesudahnya uji dengan menutup layar 5 menit lalu memeriksa bahwa `wsl -l -v` masih Running:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change standby-timeout-dc 0
powercfg /change hibernate-timeout-ac 0
powercfg /change hibernate-timeout-dc 0
powercfg /hibernate off
powercfg /change monitor-timeout-ac 10
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Di Device Manager, buka properti adaptor jaringan yang dipakai (LAN), tab Power Management, lalu matikan "Allow the computer to turn off this device to save power".

> [!IMPORTANT]
> Tiga blok berikutnya (batas RDP, port 80 dan 443, dan pemeriksaan port) hanya untuk jalur Caddy dengan IP publik, mis. VPS. **Lewati untuk laptop kantor dengan Cloudflare Tunnel**: tunnel hanya membuat koneksi keluar, jadi tidak ada port yang dibuka. Membatasi RDP ke IP kantor yang bisa berubah malah berisiko mengunci akses sendiri.

RDP adalah sasaran serangan password nomor satu di VPS Windows. Batasi ke IP milik Pemilik (periksa dulu IP itu tetap, dan siapkan konsol dari panel penyedia sebagai cadangan agar tidak terkunci):

```powershell
Set-NetFirewallRule -DisplayGroup "Remote Desktop" -RemoteAddress IP_PEMILIK
```

Buka port web di Windows Firewall, lalu di firewall panel penyedia VPS juga (dua lapis):

```powershell
New-NetFirewallRule -DisplayName "Nuara web" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow
```

Pastikan port 80 dan 443 belum dipakai proses lain (mis. IIS). Hasilnya harus kosong:

```powershell
Get-NetTCPConnection -LocalPort 80,443 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalAddress, LocalPort, OwningProcess
```

Pembaruan Windows tidak boleh me-restart server di jam kerja. Pasang dulu semua pembaruan yang tertunda dan reboot sekali, lalu di Windows 11 Pro setel lewat registri (unduh otomatis, pasang manual; tidak restart sendiri selama ada pengguna login, dan pengguna `nuara` selalu login setelah W3). Konsekuensinya reboot menjadi tugas manual bulanan (bagian 10):

```powershell
$k = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
New-Item -Path $k -Force | Out-Null
Set-ItemProperty -Path $k -Name NoAutoUpdate -Value 0 -Type DWord
Set-ItemProperty -Path $k -Name AUOptions -Value 3 -Type DWord                  # 3 = unduh otomatis, beri tahu untuk memasang
Set-ItemProperty -Path $k -Name NoAutoRebootWithLoggedOnUsers -Value 1 -Type DWord
```

Di Windows Server, pakai `sconfig` opsi 5 (Windows Update Settings) ke Manual. Nilai registri di atas dari pengetahuan umum kebijakan Windows Update, belum diuji di VPS ini; pastikan di Windows Update bahwa pengaturannya terbaca "dikelola organisasi".

## 5. Tahap W2: pasang WSL2 dan Ubuntu

PowerShell sebagai Administrator, login sebagai `nuara` (distro dimiliki pengguna yang memasangnya):

```powershell
wsl --install --no-distribution
Restart-Computer
```

Setelah menyala, login lagi sebagai `nuara`:

```powershell
wsl --install -d Ubuntu-24.04
```

Buat nama pengguna Linux dan password saat diminta. Bila muncul galat tentang virtualisasi (pesan umumnya menyebut Virtual Machine Platform atau virtualisasi di BIOS, kode `0x80370102`), titik rawan pertama gagal: hentikan di sini, minta penyedia mengaktifkan nested virtualization atau pilih Ubuntu.

Perbarui WSL (systemd dan penerusan localhost butuh WSL yang baru, dan Docker Desktop, bila kelak dipakai, minimal WSL 2.1.5), lalu periksa versi distro harus 2:

```powershell
wsl --update
wsl --version
wsl -l -v
```

Aktifkan systemd (Docker dan cron perlu systemd). Di dalam Ubuntu (`wsl -d Ubuntu-24.04`):

```bash
sudo tee /etc/wsl.conf >/dev/null <<'EOF'
[boot]
systemd=true
EOF
```

Batasi memori WSL di Windows (`C:\Users\nuara\.wslconfig`). Sesuaikan `memory` dengan RAM: 4GB untuk laptop 8 GB ini (Windows sudah memakai sekitar 2,5 GB saat diam; ini hitungan, bukan hasil uji, jadi tinjau lagi dengan `docker stats` di W4), 8GB untuk 16 GB. Menurut [dokumentasi Microsoft](https://learn.microsoft.com/en-us/windows/wsl/wsl-config), berkas ini tidak ada secara bawaan dan harus dibuat di folder profil pengguna; perubahan berlaku setelah `wsl --shutdown`:

```powershell
@"
[wsl2]
memory=4GB
swap=4GB
"@ | Set-Content -Path "$env:USERPROFILE\.wslconfig" -Encoding ascii
wsl --shutdown
wsl -d Ubuntu-24.04 -- bash -c 'free -h; systemctl is-system-running'
```

`systemctl is-system-running` harus mencetak `running` atau `degraded`. Total memori yang terlihat harus mendekati 4 GB.

## 6. Tahap W3: start otomatis, lalu UJI REBOOT #1

### Login otomatis

Unduh Sysinternals Autologon dari [halaman resminya](https://learn.microsoft.com/en-us/sysinternals/downloads/autologon), jalankan versi jendela (bukan baris perintah, supaya password tidak tersimpan di riwayat shell), isi pengguna `nuara`, domain = nama komputer, password, lalu Enable. Password disimpan terenkripsi sebagai rahasia LSA.

Bila Autologon tidak berpengaruh di Windows Server, set kebijakan tanpa Ctrl+Alt+Del:

```powershell
Set-ItemProperty -Path HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System -Name DisableCAD -Value 1
```

### Tugas penjaga WSL

PowerShell sebagai `nuara`. Tugas berjalan saat login dan menjaga distro hidup dengan satu proses yang tidak pernah selesai. Batas waktu eksekusi dimatikan karena Task Scheduler bawaannya menghentikan tugas setelah 72 jam:

```powershell
$user = "$env:COMPUTERNAME\$env:USERNAME"
$a = New-ScheduledTaskAction -Execute 'C:\Windows\System32\wsl.exe' -Argument '-d Ubuntu-24.04 -u root --exec /bin/sleep infinity'
$t = New-ScheduledTaskTrigger -AtLogOn -User $user
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
$p = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'Nuara WSL' -Action $a -Trigger $t -Settings $s -Principal $p -Force
Start-ScheduledTask -TaskName 'Nuara WSL'
Start-Sleep 20
wsl -l -v          # Ubuntu-24.04 harus Running
```

Opsional: kunci layar konsol setelah login supaya sesi yang selalu terbuka tidak bisa dipakai lewat konsol panel penyedia. Mengunci tidak menghentikan proses:

```powershell
$t2 = New-ScheduledTaskTrigger -AtLogOn -User $user; $t2.Delay = 'PT1M'
Register-ScheduledTask -TaskName 'Nuara Lock' -Action (New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument 'user32.dll,LockWorkStation') -Trigger $t2 -Principal $p -Force
```

### UJI REBOOT #1 (wajib lulus sebelum lanjut)

```powershell
Restart-Computer
```

JANGAN login lewat apa pun (RDP maupun Chrome Remote Desktop). Tunggu 5 sampai 10 menit, baru login lalu jalankan:

```powershell
wsl -l -v
wsl -d Ubuntu-24.04 -- uptime -p
Get-ScheduledTaskInfo -TaskName 'Nuara WSL' | Select-Object LastRunTime, LastTaskResult
```

Lulus bila Ubuntu `Running` dan `uptime` WSL sudah beberapa menit (kira-kira sama dengan lama sejak Windows menyala), artinya WSL naik sendiri sebelum ada yang login. Bila `uptime` hanya hitungan detik atau Ubuntu `Stopped`, Autologon atau tugasnya belum bekerja.

Cadangan bila Autologon tidak bisa dipakai: daftarkan tugas dengan pemicu `-AtStartup` dan `-LogonType Password` (password pengguna `nuara` disimpan di tugas, parameter `-Password` pada `Register-ScheduledTask -User ...`). Cara ini TIDAK terkonfirmasi: diskusi #14261 melaporkan kegagalan, dan satu blog menyebut proses latar belakang tugas startup berjalan di Session 0. Uji dengan reboot yang sama; bila gagal, pilih Ubuntu.

## 7. Tahap W4: pasang Supabase di dalam Ubuntu WSL

Buka Ubuntu (`wsl -d Ubuntu-24.04`), lalu `sudo -i`. Ikuti `runbook-selfhost.md` bagian 5, dengan perbedaan ini:

| Tahap runbook utama | Di Windows |
|---|---|
| 1 Siapkan VPS | Pakai potongan di bawah. Tidak perlu zona waktu (ikut Windows), swap (diatur `.wslconfig`), `ufw`, dan pengerasan SSH (firewall dan RDP sudah di W1) |
| 2 Pasang Supabase | Sama. `setup.sh` memasang Docker Engine di Ubuntu WSL. Jawaban `PROXY_DOMAIN` tidak dipakai |
| 3 Konfigurasi | Override BERBEDA (di bawah), tanpa Caddy. Jangan jalankan `sh run.sh config add caddy`. Nilai `.env` sama |
| 4 Nyalakan dan periksa | Pemeriksaan HTTPS dari luar baru bisa setelah W5. Pakai pemeriksaan lokal di bawah |
| 5 dan 6 Migrasi, Vault, function | Sama persis, semuanya di dalam Ubuntu |

Pengganti tahap 1:

```bash
apt-get update && apt-get install -y git curl openssl jq 7zip rclone dnsutils
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
JSON
```

Pengganti override tahap 3. Gateway hanya diikat ke loopback (penerusan localhost WSL2 membawanya ke `localhost:8000` di Windows; [dokumentasi Microsoft](https://learn.microsoft.com/en-us/windows/wsl/wsl-config) menyebut `localhostForwarding` bawaan aktif dan mencakup port yang terikat ke wildcard atau localhost). Supavisor tidak dipublikasikan:

```bash
mkdir -p /opt/nuara/config
cat > /opt/nuara/config/docker-compose.nuara.yml <<'YML'
services:
  api-gw:
    ports: !override
      - 127.0.0.1:8000:8000/tcp
  auth:
    environment:
      GOTRUE_PASSWORD_MIN_LENGTH: "8"
  functions:
    environment:
      BACKUP_CRON_SECRET: ${BACKUP_CRON_SECRET}
      RESEND_API_KEY: ${RESEND_API_KEY:-}
      MAIL_FROM: ${MAIL_FROM:-}
      MAIL_REPLY_TO: ${MAIL_REPLY_TO:-}
  supavisor:
    ports: !reset []
YML
cd /opt/nuara/supabase
cp /opt/nuara/config/docker-compose.nuara.yml .
sh run.sh config add nuara
```

Pemeriksaan lokal (pengganti `curl` HTTPS di tahap 4):

```bash
ANON="$(grep '^ANON_KEY=' .env | cut -d= -f2-)"
curl -s -o /dev/null -w 'di dalam WSL: %{http_code}\n' -H "apikey: $ANON" http://127.0.0.1:8000/auth/v1/health   # 200
```

Lalu dari PowerShell Windows, untuk membuktikan penerusan localhost:

```powershell
(Invoke-WebRequest -UseBasicParsing -Headers @{apikey='ISI_ANON_KEY'} http://127.0.0.1:8000/auth/v1/health).StatusCode   # 200
```

Bila yang pertama 200 tetapi yang kedua gagal, penerusan localhost tidak bekerja: lihat bagian 11.

## 8. Tahap W5: Cloudflare Tunnel (jalur utama untuk laptop kantor)

Tunnel hanya membuat koneksi keluar dari laptop ke Cloudflare, jadi tidak butuh IP publik atau port yang dibuka di router. Polanya sama dengan FixMaster (catatan "Akses publik: Cloudflare Tunnel" di `Self-Hosting.md` repo FixMaster, terbukti 24 Sep 2026): `cloudflared` sebagai service Windows, hostname `api.nuaraservice.my.id` menuju `http://localhost:8000`.

### W5a. Pindahkan DNS ke Cloudflare (bisa dikerjakan kapan saja, tidak bergantung W2 sampai W4)

Tunnel dengan hostname tetap butuh zona di Cloudflare, jadi nameserver domain harus pindah. Kondisi per 3 Des 2026 menurut panel SumoPod: nameserver `ns1.sumopod.com` dan `ns2.sumopod.com`, dan hanya tiga rekaman:

| Nama | Tipe | Nilai |
|---|---|---|
| `nuaraservice.my.id` | A | `216.198.79.1` |
| `nuaraservice.my.id` | A | `64.29.17.1` |
| `www.nuaraservice.my.id` | CNAME | `0ccc55db03846096.vercel-dns-017.com` |

Tidak ada MX atau TXT, jadi belum ada email di domain ini dan tidak ada rekaman Resend yang perlu disalin. Rekaman Resend baru ditambahkan di Cloudflare saat tahap 1 runbook utama (verifikasi domain SMTP).

1. Buat akun Cloudflare milik Nuara. Disarankan terpisah dari akun FixMaster supaya token tunnel dan akses tidak tercampur. Pilih "Add a domain", isi `nuaraservice.my.id`, paket Free.
2. Cloudflare memindai rekaman yang ada. Bandingkan dengan tabel di atas: harus persis tiga rekaman itu. Tambahkan yang kurang dan hapus yang tidak ada di tabel.
3. Setel ketiganya **DNS only** (awan abu-abu), bukan Proxied. Vercel menerbitkan sertifikatnya sendiri dan umumnya tidak menganjurkan proxy di depannya (pengetahuan umum, bukan hasil uji); setelah pindah, pastikan dashboard Vercel (Project, Settings, Domains) tetap menunjukkan "Valid Configuration".
4. Catat dua nameserver yang diberikan Cloudflare (bentuknya `nama.ns.cloudflare.com`). Jangan ubah apa pun di SumoPod sebelum langkah 2 dan 3 selesai.
5. Bila domain memakai DNSSEC, matikan dulu sebelum ganti nameserver, karena DS lama membuat domain tidak terselesaikan. Dari panel SumoPod yang terlihat (tab DNS Management dan Nameserver) tidak tampak DNSSEC; periksa tab Settings.
6. Di SumoPod: Domains, `nuaraservice.my.id`, tab Nameserver, Edit Nameservers, isi dua nameserver Cloudflare, simpan. Bila ditolak, hubungi dukungan SumoPod (`.my.id` diatur PANDI; FixMaster berhasil melakukan ini di registrar Indonesia lain).
7. Tunggu Cloudflare menandai domain "Active". Biasanya menit sampai hitungan jam, kadang sampai sehari. Selama menunggu, landing page tetap hidup karena SumoPod dan Cloudflare menyajikan rekaman yang sama.
8. Setelah Active, buka `https://nuaraservice.my.id` dan `https://www.nuaraservice.my.id`, dan periksa Vercel seperti di langkah 3.

Rollback: kembalikan nameserver ke `ns1.sumopod.com` dan `ns2.sumopod.com` di panel SumoPod.

### W5b. Buat tunnel dan pasang `cloudflared` (setelah W4: pemeriksaan lokal harus 200)

1. Cloudflare, Zero Trust, Networks, Tunnels, Create a tunnel, jenis Cloudflared, nama `nuara`.
2. Pilih Windows. Dashboard menampilkan perintah `cloudflared.exe service install <TOKEN>`; jalankan di PowerShell sebagai Administrator. **Token adalah kredensial**: siapa pun yang memegangnya bisa menjalankan konektor untuk tunnel ini dan menyadap lalu lintas `api.`. Jangan tangkap layar perintah itu dan jangan tempel ke chat (di FixMaster token pernah tertangkap layar dan tunnel harus dibuat ulang).
3. Di tab **Published application routes** (bukan "Hostname routes"): hostname `api.nuaraservice.my.id`, layanan `HTTP`, URL `localhost:8000`. Cloudflare menambahkan rekaman CNAME `api` sendiri (Proxied; untuk tunnel memang harus begitu).
4. Pasang aturan WAF di tingkat **domain** (`nuaraservice.my.id`, Security, Security rules, Custom rules, aksi Block). WAF di menu akun adalah Account-level (Enterprise). Alasannya: gateway Envoy juga melayani Studio di `/`, `/pg/`, `/graphql/v1`, dan `/mcp`, dan hanya lima jalur API yang boleh lewat:

```
(http.host eq "api.nuaraservice.my.id" and not starts_with(http.request.uri.path, "/rest/v1/")
 and not starts_with(http.request.uri.path, "/auth/v1/")
 and not starts_with(http.request.uri.path, "/realtime/v1/")
 and not starts_with(http.request.uri.path, "/storage/v1/")
 and not starts_with(http.request.uri.path, "/functions/v1/"))
```

5. Pastikan service start otomatis dan jalan:

```powershell
Get-Service cloudflared | Select-Object Status, StartType   # Running, Automatic
```

Bila tunnel perlu dibuat ulang, rekaman CNAME `api` milik tunnel lama tidak ikut terhapus: hapus manual di DNS, Records, baru rute baru bisa disimpan (jebakan yang terjadi di FixMaster).

### W5c. Periksa dari luar (jaringan lain, mis. data seluler di HP)

```bash
curl -s -o /dev/null -w 'auth health: %{http_code}\n' -H "apikey: ISI_ANON_KEY" https://api.nuaraservice.my.id/auth/v1/health   # 200
for p in / /mcp /graphql/v1 /pg/; do curl -s -o /dev/null -w "$p -> %{http_code}\n" https://api.nuaraservice.my.id$p; done          # semuanya 403 (diblokir WAF)
```

Dua kode galat Cloudflare yang umum: 502 berarti `cloudflared` hidup tetapi WSL atau Docker mati; Error 1033 berarti `cloudflared` tidak tersambung (service mati atau token salah).

Port database (5432 dan 6543) tidak dipublikasikan sama sekali di varian ini, dan tidak ada port masuk yang dibuka di Windows Firewall.

## 8b. Alternatif W5: Caddy di Windows (hanya bila ada IP publik, mis. VPS)

Caddy bawaan Supabase tidak dipakai. Caddy Windows menerima 80 dan 443, mengurus sertifikat Let's Encrypt, dan meneruskan hanya lima jalur API.

Prasyarat: rekaman `A` `api.nuaraservice.my.id` sudah menunjuk IP VPS (`nslookup api.nuaraservice.my.id`).

PowerShell sebagai Administrator:

```powershell
New-Item -ItemType Directory C:\caddy -Force | Out-Null
Invoke-WebRequest "https://caddyserver.com/api/download?os=windows&arch=amd64" -OutFile C:\caddy\caddy.exe
C:\caddy\caddy.exe version

@"
api.nuaraservice.my.id {
    @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/*
    handle @api {
        reverse_proxy 127.0.0.1:8000
    }
    handle {
        respond "Tidak ditemukan" 404
    }
    header -Server
}
"@ | Set-Content -Path C:\caddy\Caddyfile -Encoding ascii
C:\caddy\caddy.exe validate --config C:\caddy\Caddyfile
```

Daftarkan sebagai tugas saat startup, akun SYSTEM, tanpa batas waktu, restart otomatis bila mati:

```powershell
$a = New-ScheduledTaskAction -Execute 'C:\caddy\caddy.exe' -Argument 'run --config C:\caddy\Caddyfile'
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$p = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'Nuara Caddy' -Action $a -Trigger $t -Settings $s -Principal $p -Force
Start-ScheduledTask -TaskName 'Nuara Caddy'
```

Periksa dari komputer lain (bukan VPS):

```bash
curl -s -o /dev/null -w 'auth health: %{http_code}\n' -H "apikey: ISI_ANON_KEY" https://api.nuaraservice.my.id/auth/v1/health   # 200
for p in / /mcp /graphql/v1 /pg/; do curl -s -o /dev/null -w "$p -> %{http_code}\n" https://api.nuaraservice.my.id$p; done          # semuanya 404
```

Port database, 5432 dan 6543, tidak dipublikasikan sama sekali di varian ini, dan Windows Firewall hanya membuka 80, 443 (dan RDP terbatas).

## 9. Tahap W6: sisa runbook utama

Lanjutkan `runbook-selfhost.md` tahap 7 sampai 12. Perbedaannya:

| Tahap | Perbedaan di Windows |
|---|---|
| 7 Uji lengkap | Sama (dari PC lewat `https://api...`) |
| 8 Buang stack uji | Sama. `down -v` aman: tunnel, DNS, dan WAF ada di `cloudflared` dan Cloudflare, bukan di stack Docker. (Varian Caddy: sertifikatnya ada di Windows, jadi tidak terhapus dan tidak kena batas penerbitan Let's Encrypt) |
| 9 dan 10 | Sama |
| 11 Backup | Skrip dan cron sama, dijalankan di dalam Ubuntu. Cron hanya jalan selama distro hidup, jadi bergantung pada tugas penjaga. Cek `systemctl is-active cron`. Tambahan pemantauan: kabar backup di `STATUS.txt` harus tetap diperbarui |
| 11 Pulih | Bila file disk WSL rusak: `wsl --unregister Ubuntu-24.04`, pasang distro baru (W2), lalu pulihkan dari arsip seperti di runbook utama |
| 12 Uji reboot | UJI REBOOT #2: restart Windows, JANGAN login RDP, tunggu 10 menit, lalu dari luar `https://api.nuaraservice.my.id/functions/v1/health` harus memuat `"db":"up"` |

## 9b. Keadaan nyata komputer Nuara (diperiksa 9 Des 2026)

Dicatat dari pemeriksaan langsung di komputer produksi, bukan dari rancangan. Bila berbeda dengan bagian lain berkas ini (mis. contoh pengguna `nuara`, atau tahap 11 runbook utama), bagian ini yang berlaku. Tidak ada rahasia di sini; nilainya ada di `.env` dan pengelola password.

| Hal | Kenyataan |
|---|---|
| Komputer | Windows 11, host `DESKTOP-PTPOQ8S`, pengguna Windows `AIO`. WSL2 distro `Ubuntu-24.04`, masuk sebagai `root` |
| Folder Supabase | `/opt/nuara/supabase`: `docker-compose.yml`, `docker-compose.envoy.yml`, `docker-compose.nuara.yml` (override Nuara), `.env` (izin 600), `.env.sebelum-resend` |
| Gateway | Envoy, `127.0.0.1:8000`. Tanpa Caddy atau Kong |
| Data database | `/opt/nuara/supabase/volumes/db/data` (bind mount, bukan volume Docker bernama). Volume bernama hanya `supabase_db-config` dan `supabase_deno-cache` |
| Berkas lain di `/opt/nuara` | `terapkan-migrasi.sh` (penerap migrasi; pakai ini, bukan `docker exec` manual), `setup.sh`, `config/`, `app-supabase/`, `src/` |
| Mulai sendiri | Semua kontainer `restart: unless-stopped`; `docker` dan `cron` aktif di systemd; tugas Windows `Nuara WSL` berjalan; layanan `cloudflared` `Automatic` dan `Running` |
| Dashboard (frontend) | Vercel, proyek `dashboard`. Production dibangun dari `main`; branch lain hanya menghasilkan Preview. Tidak berjalan di komputer ini |
| Disk | `df` di WSL2 menampilkan 1007G: itu batas maksimum disk virtual, bukan ruang kosong. Yang menentukan ruang kosong drive C: (9 Des 2026: 72 GB kosong, 46 GB terpakai). Lokasi `ext4.vhdx` belum ditemukan di `%LOCALAPPDATA%` |
| Cadangan bawaan aplikasi | Job `pg_cron` `fixmaster-auto-backup` (`0 18 * * *` UTC = 01:00 WIB) ke bucket `org-backups`, dan `fixmaster-backup-email` tiap Senin. Tersimpan di komputer yang sama, jadi bukan cadangan luar |

### Cadangan terjadwal (terpasang 9 Des 2026)

Versi sederhana dari skrip tahap 11 runbook utama: `/opt/nuara/nuara-backup.sh`.

- Isi arsip: dump database (`pg_dump -Fc` sebagai `supabase_admin`), `.env`, ketiga berkas compose, `volumes/functions`, `volumes/proxy` dan `volumes/storage` bila ada, `terapkan-migrasi.sh`, `config/`. Dienkripsi 7-Zip AES-256 (nama berkas ikut terenkripsi), diuji sesudah dibuat.
- Tujuan: `C:\Users\AIO\Documents\nuara-backup\` (dari WSL2: `/mnt/c/Users/AIO/Documents/nuara-backup`). Simpan 28 arsip terbaru. `STATUS.txt` di folder itu berisi `OK ...` atau `GAGAL ...` dengan waktunya.
- Jadwal: `/etc/cron.d/nuara-backup`, pukul 02:00 dan 13:00 WIB. Log: `/var/log/nuara-backup.log`.
- Password arsip: `/root/.config/nuara/backup-pw` (izin 600). **Salinannya wajib ada di pengelola password**; tanpanya arsip tidak bisa dibuka. Membuatnya: `read -rsp` ke berkas itu (jangan lewat `echo`, supaya tidak masuk riwayat shell).
- Salinan luar: skrip ikut mengunggah ke remote rclone `gdrive:nuara-backup` begitu remote bernama `gdrive` ada (`rclone listremotes`) dan menghapus arsip di sana yang lebih tua dari 14 hari. Remote `gdrive` tersambung sejak 9 Des 2026 dengan izin `drive.file` (rclone hanya melihat berkas yang ia buat sendiri, bukan seluruh Drive; sengaja lebih sempit dari `scope=drive` di runbook utama). Akibatnya `rclone lsd gdrive:` gagal dengan `ACCESS_TOKEN_SCOPE_INSUFFICIENT` (ia mencoba mendaftar Shared Drives): itu normal, jangan dipakai. Cek dengan `rclone lsf gdrive:nuara-backup`. Token ada di `/root/.config/rclone/rclone.conf` (izin 600). Menyambung ulang: `rclone config create gdrive drive scope=drive.file config_is_local=false`, lalu `rclone config reconnect gdrive:`; jawab `n` untuk browser otomatis, jalankan perintah `rclone authorize ...` yang tercetak di PowerShell Windows (`winget install Rclone.Rclone`), dan tempel hasilnya di `config_token>`.
- Cek harian cukup: `cat /mnt/c/Users/AIO/Documents/nuara-backup/STATUS.txt` (harus `OK` dengan tanggal hari ini).
- Hasil uji pertama: arsip 955 KB, `OK`.

### Uji pulih (dilakukan 9 Des 2026: lulus)

Dilakukan di komputer produksi yang sama, jadi bukan stack Supabase kedua (port dan nama kontainer bentrok). Yang diuji: arsip dari Drive bisa dibuka dengan password, dump terbaca, dan datanya utuh. Yang BELUM diuji: memasang stack baru dari `.env` dan berkas compose lalu menerapkan migrasi (runbook utama tahap 11, "Uji pulih"); lakukan sekali di komputer lain atau saat ada jeda.

1. Ambil arsip terbaru: `rclone copy gdrive:nuara-backup /tmp/uji-pulih --include 'nuara-*.7z'`, lalu `7z x -p"$(cat /root/.config/nuara/backup-pw)" <arsip> -oisi`. Folder `isi` memuat `.env`: hapus sesudahnya.
2. Postgres sementara dengan image yang sama, tanpa port dan tanpa volume: `docker run -d --name uji-pulih -e POSTGRES_PASSWORD=hanya-uji $(docker inspect supabase-db --format '{{.Config.Image}}')`, tunggu `pg_isready`.
3. `docker cp nuara.dump uji-pulih:/tmp/`, `createdb -U supabase_admin uji_pulih`, lalu `pg_restore -U supabase_admin -d uji_pulih --no-owner --no-privileges /tmp/nuara.dump`. Beberapa galat soal `pg_cron` atau role yang tak ada di kontainer sementara wajar.
4. Bandingkan jumlah baris `public.services`, `public.service_contacts`, `public.memberships`, `auth.users` di produksi dan di `uji_pulih`. Hasil 9 Des 2026: sama.
5. Bersihkan: `docker rm -f uji-pulih` dan hapus `/tmp/uji-pulih`.

Ulangi uji ini tiap 3 bulan (jadwal di bagian 10).

### Pemantau uptime (terpasang 9 Des 2026)

UptimeRobot paket gratis, pengecekan tiap 5 menit, alarm ke email dan aplikasi HP Pemilik. Dua monitor:

| Monitor | Jenis dan alamat | Alarm bila |
|---|---|---|
| Nuara Supabase API | Keyword, `https://api.nuaraservice.my.id/functions/v1/health`, kata kunci `"db":"up"` | kata kunci tidak ada |
| Nuara Dashboard | HTTP(s), `https://app.nuaraservice.my.id/` | tidak membalas 2xx |

Alarm uji (kata kunci diganti sementara menjadi `"db":"down"`) sampai ke email dan HP. Arti alarm: hanya API yang Down berarti WSL2 atau Docker mati; `522`, `1033`, atau tidak terhubung berarti `cloudflared` atau komputer mati; hanya Dashboard yang Down berarti masalah di Vercel. Fungsi `health` memeriksa tabel `organizations` (warisan FixMaster); bila tabel itu kelak dihapus, balasannya `"db":"down"` dan alarm palsu menyala.

Belum dikerjakan: uji pulih stack penuh dan UJI REBOOT #2.

## 10. Perawatan khusus Windows

| Kapan | Apa |
|---|---|
| Bulanan | Backup manual dulu. Pasang pembaruan Windows, `wsl --update`, reboot. Setelah itu ulangi uji reboot #2 (tanpa login RDP). Jangan lewati: pembaruan Windows adalah penyebab paling mungkin WSL berhenti naik sendiri |
| Setelah `wsl --shutdown` manual | Tugas penjaga ikut berhenti. Jalankan `Start-ScheduledTask 'Nuara WSL'` atau reboot |
| Bulanan | `Get-PSDrive C` dan `wsl -d Ubuntu-24.04 -- df -h /`. File disk WSL tidak menyusut sendiri |
| Tiap 3 bulan | Uji pulih (runbook utama, tahap 11) |
| Selalu | Tutup sesi RDP atau Chrome Remote Desktop dengan Disconnect, jangan Sign out atau Log off (itu mematikan WSL dan kontainer) |
| Selalu | Pemantau UptimeRobot di luar laptop (runbook utama, tahap 11). Alarm `502` dari Cloudflare berarti WSL atau Docker mati sementara Windows hidup; Error 1033 berarti `cloudflared` mati |
| Setelah listrik padam atau laptop dipindah | `Get-Service cloudflared`, `wsl -l -v`, lalu uji `https://api.nuaraservice.my.id/functions/v1/health` dari luar. Laptop yang mati total harus dinyalakan orang di kantor |

## 11. Masalah umum

| Gejala | Penyebab yang paling mungkin | Tindakan |
|---|---|---|
| `wsl --install` galat virtualisasi (`0x80370102`) | Nested virtualization tidak diteruskan penyedia | Hubungi penyedia, atau pilih Ubuntu |
| Setelah reboot, `wsl -l -v` menunjukkan `Stopped` | Autologon tidak aktif, tugas tidak jalan, atau password kedaluwarsa | Cek Autologon, `Get-ScheduledTaskInfo 'Nuara WSL'`, `PasswordNeverExpires` |
| Cloudflare (atau Caddy) menjawab 502 | `cloudflared` hidup, tetapi WSL belum naik, Docker belum jalan, atau penerusan localhost putus | Dari Windows: `Invoke-WebRequest http://127.0.0.1:8000/...`. Bila gagal: `wsl --shutdown`, `Start-ScheduledTask 'Nuara WSL'`, tunggu 2 menit. Di Ubuntu: `systemctl status docker`, `sh run.sh status` |
| Penerusan localhost gagal padahal Docker sehat | Port gateway tidak ikut diteruskan | Pastikan `docker ps` menampilkan `127.0.0.1:8000->8000`; coba ikat ke `0.0.0.0:8000` di override (Windows Firewall tetap hanya membuka 80, 443, jadi tidak terbuka ke internet; periksa itu) |
| Caddy tidak dapat sertifikat | Port 80 dipakai proses lain, DNS belum menunjuk, atau firewall penyedia menutup 80 | `Get-NetTCPConnection -LocalPort 80`, `nslookup`, buka port di panel penyedia. Log: `C:\caddy` (jalankan `caddy.exe run` sekali di jendela untuk melihat pesan) |
| Server restart sendiri di jam kerja | Pembaruan otomatis Windows | W1: setel pembaruan manual |
| Tugas berhenti setelah 3 hari | Batas 72 jam bawaan Task Scheduler | Pastikan `-ExecutionTimeLimit ([TimeSpan]::Zero)` terpasang pada kedua tugas |
| Cloudflare menjawab Error 1033 | Service `cloudflared` mati, token salah, atau tunnel dihapus | `Get-Service cloudflared`, `Start-Service cloudflared`, cek status tunnel di dashboard Zero Trust |
| Domain tidak terselesaikan setelah ganti nameserver | Nameserver salah ketik, DNSSEC lama masih aktif, atau belum menyebar | Cek ejaan di panel SumoPod; matikan DNSSEC; kembalikan ke `ns1.sumopod.com` dan `ns2.sumopod.com` bila mendesak |

## 12. Sumber

- [Install WSL on Windows Server (Microsoft)](https://learn.microsoft.com/en-us/windows/wsl/install-on-server): `wsl --install` di Server 2022 dan 2025.
- [Advanced settings configuration in WSL (Microsoft)](https://learn.microsoft.com/en-us/windows/wsl/wsl-config): `.wslconfig`, `localhostForwarding`.
- [Use systemd to manage Linux services with WSL (Microsoft)](https://learn.microsoft.com/windows/wsl/systemd): `[boot] systemd=true`.
- [Install Docker Desktop on Windows (Docker)](https://docs.docker.com/desktop/setup/install/windows-install/): Docker Desktop tidak didukung di Windows Server; Windows 11 23H2 (build 22631) atau lebih baru dengan WSL 2.1.5 atau lebih baru.
- [Windows 11 24H2 Home and Pro reached end of support (BleepingComputer)](https://www.bleepingcomputer.com/news/microsoft/microsoft-windows-11-24h2-home-and-pro-reached-end-of-support/): 24H2 berhenti 13 Okt 2026.
- [Accessing network applications with WSL (Microsoft)](https://learn.microsoft.com/en-us/windows/wsl/networking): mode mirrored, minimal Windows 11 22H2.
- [RDP Win-11 Home Into Win-11 Pro (Microsoft Q&A)](https://learn.microsoft.com/en-us/answers/a/12753520): Home tidak bisa menjadi host Remote Desktop.
- [Using wsl2 in Production on Windows Server 2025, microsoft/WSL#14261](https://github.com/microsoft/WSL/discussions/14261): masalah start otomatis tanpa login, belum terjawab.
- [Unable to start WSL from a Scheduled Task (Microsoft Q&A)](https://learn.microsoft.com/en-us/answers/questions/1184579/unable-to-start-wsl-from-a-scheduled-task).
- [Unable to install WSL on Azure VM (Microsoft Q&A)](https://learn.microsoft.com/en-us/answers/questions/2282414/unable-to-install-wsl-on-azure-vm-windows-11) dan [WSL di EC2 (AWS)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/install-wsl-on-ec2-windows-instance.html): WSL2 butuh nested virtualization di VM.
- [Nameservers (Cloudflare Docs)](https://developers.cloudflare.com/dns/nameservers/) dan [Full setup (Cloudflare Docs)](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/): nameserver diubah di registrar tempat domain terdaftar.
- Catatan FixMaster `docs/obsidian-vault/Self-Hosting.md`, bagian "Akses publik: Cloudflare Tunnel": pola `cloudflared`, aturan WAF, dan jebakan UI Cloudflare yang sudah terjadi.
