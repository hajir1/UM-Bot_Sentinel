# UM Web Monitor

Bot ini memantau kesehatan website Universitas Negeri Malang. Hasilnya dikirim ke **Telegram** sebagai ringkasan pesan dan file **Excel (.xlsx)**. Bot dijalankan otomatis oleh **GitHub Actions**.

> Bot ini **hanya membaca** (request GET/HEAD) seperti pengunjung biasa. Bot tidak login, tidak mengisi atau submit form, dan tidak melakukan pemindaian kerentanan maupun load test.

## Apa saja yang dicek

| Kategori | Isi |
|---|---|
| Ketersediaan | Situs bisa diakses atau tidak, kode HTTP, waktu respons, dan redirect ke domain lain |
| Bug | Halaman 404/500, teks error PHP/WordPress, link rusak (internal dan eksternal), gambar rusak |
| Performa | Waktu respons server, dan pada mode lengkap Lighthouse mobile beranda (3 kali; nilai median dan rentang min–max untuk skor, LCP, CLS, TBT, dan metrik lainnya) |
| SEO teknis | Title, panjang meta description, H1, canonical, noindex, robots.txt, sitemap, viewport, lang, alt gambar, judul kembar |
| Keamanan (pasif) | SSL (valid dan sisa hari), redirect http ke https, security header, versi server/WordPress yang terlihat, mixed content, readme.html, directory listing |
| Pemeliharaan | WordPress belum versi terbaru, SSL hampir habis |
| Branding | Favicon, og:image/og:title (pratinjau saat dibagikan di medsos), tahun copyright footer yang usang, **konten tidak diperbarui > 30/90 hari** (dari sitemap) |
| Perubahan | Dibandingkan dengan laporan sebelumnya: **masalah baru**, **sudah diperbaiki**, situs yang berubah status, serta catatan jika mode atau cakupan halaman berbeda |
| Firewall | Kalau firewall menolak bot (HTTP 403/429), situs ditandai **DIBLOKIR** dan tidak dinilai, supaya laporan tidak salah menyebut situs rusak |

Isi file Excel:
- **Ringkasan**: kartu angka utama dan tabel skor kesehatan per situs dengan warna merah/kuning/hijau.
- **Perubahan**: masalah baru dan masalah yang sudah diperbaiki sejak laporan sebelumnya.
- **Masalah**: semua temuan, diurutkan dari Kritis sampai Rendah, lengkap dengan saran perbaikan.
- **Link Rusak**: daftar link dan gambar rusak beserta halaman tempat ditemukannya.
- **Halaman**: detail setiap halaman yang dicek.
- **Keamanan**: SSL, header, CMS, robots, dan sitemap.
- **Lighthouse**: median dari tiga pengukuran beranda dan rentang min–max tiap metrik (mode lengkap; mode penuh hanya jika `LIGHTHOUSE_ON_FULL=1`).

## Tiga mode

| Mode | Isi | Durasi perkiraan |
|---|---|---|
| **cepat** | Maksimum `maxPages` halaman, 80 link, dan 40 gambar per situs. Prioritas halaman: beranda → menu navigasi dan submenu → `newestSitemapPages` terbaru → tautan beranda lain jika slot masih tersedia. | 5–10 menit |
| **lengkap** | Prioritas halaman sama seperti cepat, ditambah Lighthouse beranda (3 kali, nilai median) | 10–20 menit |
| **penuh** | **Crawl semua halaman**: URL sitemap ditambah halaman yang ditemukan lewat link internal, hingga batas `crawlMaxPages` per situs (saat ini 9.000; Journal UM memiliki batas khusus). Link dan gambar pada halaman tersebut ikut dicek. | Bergantung jumlah halaman |

Di mode cepat/lengkap, semua halaman menu statis di HTML beranda didahulukan daripada halaman sitemap. Jika batas `maxPages` menghalangi sebagian menu, jumlah menu yang belum dicek tercatat di Ringkasan dan data laporan. Link menu ke host/subdomain lain tetap diuji sebagai link, tetapi tidak ikut dicrawl sebagai halaman internal; jumlahnya juga dicatat. Deteksi otomatis mencakup elemen `nav`, `header`, dan menu WordPress/submenu yang ada di HTML. Dropdown yang baru dibuat setelah JavaScript berjalan tidak terdeteksi.

URL ber-query, ber-anchor, `mailto:`, `tel:`, dan path `/cdn-cgi/` diabaikan. Cakupan mode dan jumlah halaman disimpan per laporan; jika cakupan antar-run berbeda, sheet **Perubahan** memberi catatan dan tidak menyebut temuan lama sebagai sudah diperbaiki.

## Tier situs

| Tier | Situs |
|---|---|
| 1 | UM (Utama) |
| 2 | FMIPA, FEB, FT, FIK, FIS, FPsi, FV, FK, FIP, Sastra, Pascasarjana |
| 3 | Sustainability, LP2M, PMB / Seleksi, Warta UM, Journal UM |

Saat ini jadwal otomatis hanya memeriksa Tier 1:

| WIB | Mode | Tier |
|---|---|---|
| 06:00 setiap hari | **lengkap** | 1 |
| Minggu 01:00 | **penuh** | 1 |

Jadwal GitHub bisa terlambat 5 sampai 30 menit. Run manual tanpa tier/nama situs memeriksa semua situs. Jika `only` dan `tier` digunakan bersamaan, bot memeriksa irisan keduanya.

## Cara pasang (sekali saja)

### 1. Buat bot Telegram
1. Di Telegram, chat **@BotFather**, kirim `/newbot`, lalu ikuti langkahnya. Simpan **token** yang diberikan (contoh `123456:ABC-...`).
2. Kirim pesan apa saja ke bot baru tersebut. Kalau laporan mau dikirim ke grup, masukkan bot ke grup itu lalu kirim satu pesan di grup.
3. Buka `https://api.telegram.org/bot<TOKEN>/getUpdates` di browser dan cari `"chat":{"id": ...}`. Angka itu adalah **chat id** (untuk grup diawali tanda minus).

### 2. Upload ke GitHub
1. Buat repo **privat** baru, misalnya `um-web-monitor`. Repo sebaiknya privat karena laporannya memuat temuan kelemahan situs.
2. Upload semua file di folder ini, **termasuk folder `.github`**.
   - Lewat terminal: `git init && git add . && git commit -m "init" && git branch -M main && git remote add origin https://github.com/<user>/um-web-monitor.git && git push -u origin main`
   - Lewat web: *Add file → Upload files*. File di folder `.github/workflows/` kadang tidak ikut ter-upload lewat drag-and-drop. Kalau begitu, buat file `.github/workflows/monitor.yml` lewat *Add file → Create new file* lalu tempel isinya.

### 3. Isi secrets
Buka repo, lalu **Settings → Secrets and variables → Actions → New repository secret**:
- `TELEGRAM_BOT_TOKEN`: token dari BotFather
- `TELEGRAM_CHAT_ID`: chat id. Kalau tujuannya lebih dari satu, pisahkan dengan koma, misalnya `12345,-100987654`.
- `MONITOR_HEADER` (opsional): header whitelist dari UPT TIK, misalnya `X-UM-Monitor: abc123`.
- `SHEETS_WEB_APP_URL` dan `SHEETS_WEB_APP_TOKEN`: untuk mengirim temuan dan skor ringkas pada mode penuh; temuan yang berlaku pada banyak halaman dikirim sebagai satu baris per URL, sedangkan setiap link/gambar rusak dibuat satu baris per item; temuan identik tidak ditambahkan ulang tanpa memandang status.

Untuk Google Sheets, salin isi [apps-script/Code.gs](./apps-script/Code.gs) ke project Apps Script yang terhubung ke spreadsheet. Temuan dicocokkan berdasarkan situs, kategori, masalah, detail, dan URL halaman (awalan lama `[Muncul lagi]` diabaikan), lalu duplikat dilewati tanpa memandang statusnya. Tambahkan Script Properties `SPREADSHEET_ID` dan `CHERIO_SHARED_TOKEN`, jalankan `setupSpreadsheet()` sekali, lalu deploy ulang sebagai Web App (Execute as: Me; akses: Anyone). Simpan URL `/exec` dan token yang sama sebagai GitHub Actions secrets di atas. Jangan menaruh token di kode atau membagikannya ke chat.

Lalu buka **Settings → Actions → General → Workflow permissions** dan pilih **Read and write permissions**. Izin ini dibutuhkan untuk menyimpan data dashboard ke branch `data`.

### 4. Uji coba
Buka tab **Actions → Monitor Web UM → Run workflow**. Pilih mode, opsional isi `tier` (mis. `2,3`) atau `only` (nama situs), dan `trigger` (default `manual`). Biarkan tier dan only kosong untuk memeriksa semua situs. Laporan akan masuk ke Telegram dalam beberapa menit. File Excel tersimpan pada halaman run di bagian *Artifacts*.

### Jika pengiriman Telegram gagal

Jika log menunjukkan `Telegram returned 404 Not Found`, biasanya token bot tidak valid/kedaluwarsa atau `TELEGRAM_API` diarahkan ke URL yang salah. Periksa token di `.env` (atau GitHub secret `TELEGRAM_BOT_TOKEN`): salin ulang token dari BotFather tanpa awalan `bot`, spasi, atau tanda kurung placeholder. Jangan mengirim atau menempelkan token ke chat. Verifikasi sendiri token dengan membuka `https://api.telegram.org/bot<TOKEN>/getMe`; respons yang berhasil memuat `"ok": true`. Jika `getMe` juga 404, buat/ganti token melalui BotFather. `TELEGRAM_API` sebaiknya tidak diatur, agar memakai `https://api.telegram.org`.

Untuk error `chat not found`, periksa `TELEGRAM_CHAT_ID`, kirim `/start` ke bot terlebih dahulu, atau pastikan bot sudah bergabung ke grup tujuan. Laporan dan data dashboard tetap disimpan lokal walaupun pengiriman Telegram gagal.

## Dashboard web

Dashboard menampilkan statistik, daftar masalah, link/halaman rusak, keamanan, performa, dan grafik riwayat termasuk pemicu serta durasi. Riwayat mencatat tier/situs yang diperiksa dan status run; format lama tetap dapat dibaca. Dari panel **Jalankan**, pilih mode, tier, dan/atau situs. Tier 2 dan 3 bisa dipilih di panel yang sama.

### A. Lokal (di laptop)
```bash
npm run dashboard        # buka http://localhost:3000
npm run dashboard:demo   # coba dengan situs tiruan
```
Tombol **▶ Jalankan** akan menjalankan bot di laptop dan menampilkan log-nya. Centang *Kirim ke Telegram* kalau laporan juga mau dikirim (membutuhkan `.env`). Dashboard hanya bisa dibuka dari laptop itu sendiri.

### B. Online (data dari GitHub Actions)
Setiap run di GitHub Actions menyimpan `data.json` dan `history.json` ke branch **`data`** di repo. Untuk melihatnya:
1. Buat **fine-grained token** di GitHub: *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*. Pilih **hanya repo ini**, lalu beri izin **Actions: Read and write** dan **Contents: Read-only**.
2. Buka file `dashboard/index.html` langsung di browser (klik dua kali file-nya), lalu klik **Pengaturan** dan isi repo (`user/um-web-monitor`) serta token. Token hanya disimpan di browser itu.
3. Tombol **▶ Jalankan** sekarang memicu GitHub Actions, dan dashboard memperbarui dirinya sendiri setelah run selesai.

Kalau ingin dashboard bisa dibuka lewat link: upload folder `dashboard/` ke hosting statis gratis seperti Netlify Drop atau Cloudflare Pages. File ini tidak berisi token atau data apa pun. Setiap orang harus memasukkan token miliknya sendiri. GitHub Pages hanya gratis untuk repo publik, jadi tidak disarankan di sini.

## Kalau situs "DIBLOKIR" (HTTP 403)
Artinya firewall/WAF UM menolak request bot, padahal situsnya kemungkinan normal. Bot tidak akan mencoba mengakali firewall. Solusi resminya adalah minta **UPT TIK** mem-whitelist bot dengan salah satu cara berikut:
- **IP** komputer yang menjalankan bot. IP GitHub Actions berganti-ganti, jadi untuk cara ini sebaiknya bot dijalankan dari server/komputer kampus.
- **User-Agent** `UM-Web-Monitor/1.0`.
- **Header rahasia** (paling praktis untuk GitHub Actions). UPT TIK menentukan nama dan nilai header, misalnya `X-UM-Monitor: abc123`. Isi secret `MONITOR_HEADER` di GitHub dengan teks persis `X-UM-Monitor: abc123` (atau taruh di `.env` untuk lokal). Bot akan mengirim header itu di setiap request.

## Mengubah daftar situs
Edit `sites.yml`. Setiap situs memiliki `name`, `url`, dan `tier` (1/2/3). Pengaturan seperti `maxPages` dan `maxLinks` bisa diubah untuk semua situs sekaligus atau ditimpa per situs.

Prioritas halaman juga dapat diatur di `settings` (default global) atau dioverride per situs:

```yaml
settings:
  maxPages: 12
  newestSitemapPages: 5
sites:
  - name: UM (Utama)
    url: https://um.ac.id/
    maxPages: 40
    # navSelector: 'nav.main-navigation'  # opsional, jika deteksi otomatis tidak sesuai
    # pinnedPages:                         # opsional, ikut prioritas menu
    #   - https://seleksi.um.ac.id/
    #   - https://um.ac.id/kontak/
```

`maxPages` mencakup beranda. `pinnedPages` diprioritaskan setelah link menu; situs lain yang dicantumkan sebagai pin akan dicek sebagai halaman pilihan, tetapi tidak diikuti untuk crawl internal. Mode penuh tetap mengikuti sitemap dan link internal hingga `crawlMaxPages`.

## Suppression, alert, dan deteksi pasif

- Atur pengecualian di `ignore.yml`. Contoh: `situs` (opsional), `kode` atau `jenis` temuan (opsional), `url` (substring atau regex `/pola/flags` opsional), `alasan` (wajib), serta `sampai: YYYY-MM-DD` (opsional). Temuan yang cocok tidak masuk skor, perbandingan, atau Telegram, tetapi tetap masuk sheet Excel **Diabaikan** dengan alasan. Aturan kedaluwarsa juga dicantumkan dan tidak diterapkan.
- Bot mengirim alert Telegram singkat terpisah hanya saat status berubah UP↔DOWN, masalah Kritis baru ditemukan, atau SSL melintasi ambang 14/7 hari. Alert membandingkan dengan laporan sebelumnya agar kondisi yang sama tidak dikirim berulang.
- `suspicious.yml` mengatur kata kunci spam/judi dan domain eksternal tepercaya. Bot memeriksa HTML yang sudah diambil untuk kata kunci, link eksternal tersembunyi, dan script/iframe dari domain yang tidak dikenal; tidak ada request tambahan. Ini heuristik, bukan jaminan keamanan, dapat menghasilkan false positive, dan setiap temuan harus diverifikasi manual. Kutipan konteks serta URL halaman disertakan.

## Perintah Telegram melalui Cloudflare Worker

Worker opsional berada di [`worker/`](./worker/). Ikuti [petunjuk deploy Worker](./worker/README.md) untuk mengatur webhook, whitelist chat/user, secret, token GitHub dengan izin minimum, dan menu BotFather. Perintah yang tersedia: `/cepat`, `/lengkap`, `/penuh` (memerlukan konfirmasi), `/um`, `/fakultas`, `/lainnya`, `/cek <nama situs> [mode]`, `/status`, `/laporan`, dan `/help`. Worker menolak dispatch baru jika ada run yang sedang berjalan atau mengantre.

Untuk pemantauan ketersediaan lebih rapat tanpa menambah kode ke bot, pertimbangkan **UptimeRobot** (layanan eksternal): pasang monitor HTTP untuk seluruh situs dengan interval 5 menit. Layanan eksternal ini hanya memberi sinyal uptime dan terpisah dari laporan Excel/Telegram bot.

## Uji coba di komputer sendiri (sebelum ke GitHub Actions)

Yang dibutuhkan: **Node.js 20 atau lebih baru**, dan **Google Chrome** khusus untuk mode lengkap.

```bash
cd um-web-monitor
npm ci                      # install dependensi (sekali saja)

npm run test:mock           # 1) uji ke situs TIRUAN, tanpa internet. Cek bahwa bot jalan.
npm run test:mock -- penuh  #    uji crawl penuh ke situs tiruan

npm run dev -- --only FT    # 2) uji ke 1 situs asli, mode cepat
npm run dev                 #    semua situs, mode cepat
npm run dev:lengkap         #    dengan Lighthouse (butuh Chrome)
npm run dev:penuh -- --only FT   # crawl penuh 1 situs (bisa lama)
npm run dev:tier1           # mode cepat untuk Tier 1
npm run dev:tier2           # mode cepat untuk Tier 2
npm run dev:tier3           # mode cepat untuk Tier 3
npm run dev -- --tier 2,3   # gabungan Tier 2 dan 3

npm run dev:kirim -- --only FT   # 3) sama seperti dev, tapi laporan DIKIRIM ke Telegram
```

- Semua perintah `dev` **tidak mengirim apa pun ke Telegram**. Laporan Excel hanya disimpan di folder `reports/`, dan ringkasannya tampil di terminal.
- Untuk menguji pengiriman Telegram, salin `.env.example` menjadi `.env`, isi token dan chat id, lalu jalankan `npm run dev:kirim`. File `.env` tidak ikut ter-upload ke GitHub.
- Opsi `--only` memakai nama persis seperti di `sites.yml`, dipisah koma, misalnya `--only "FT,FIK"`. Kalau namanya mengandung spasi atau garis miring, beri tanda kutip: `--only "PMB / Seleksi"`.
- Opsi `--tier` menerima 1, 2, atau 3, dipisah koma; variabel lingkungan `TIER` juga didukung. Nama situs tidak dikenal dan irisan kosong menghasilkan pesan error.
- Perintah yang sama berjalan di Windows, Mac, maupun Linux.
- Kalau Lighthouse tidak menemukan Chrome, isi `CHROME_PATH` di `.env`.

## Kuota GitHub Actions
Perkiraan jadwal baru: sekitar 30 run harian mode lengkap × 10–20 menit ditambah 4 run mingguan mode penuh × 60–180 menit, yaitu kira-kira **540–1.320 menit per bulan** sebelum run manual. Jika kuota repo privat kamu masih 2.000 menit/bulan, perkiraan ini berada di bawah kuota tetapi run manual dan durasi aktual bisa menambah pemakaian. Kuota dapat berubah; durasi aktual tersedia di tab Actions dan riwayat dashboard. Tier 1 hanya satu situs, sehingga durasi run penuh mingguan biasanya lebih rendah daripada crawl semua 17 situs. Jika pemakaian mendekati batas, kurangi batas crawl atau jadwalkan run penuh lebih jarang.

Hasil `data.json` dan `history.json` disimpan pada branch `data` (satu commit yang diperbarui), sedangkan Excel dan isi `reports/` hanya diunggah sebagai artifact Actions dengan masa simpan 30 hari. File Excel tidak disimpan di branch utama.

