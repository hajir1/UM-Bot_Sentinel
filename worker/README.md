# Telegram Worker

Worker ini menerima webhook Telegram yang diverifikasi, membatasi chat/user, lalu memicu workflow GitHub Actions. Bot pemantau utama tetap berjalan di GitHub Actions.

## Deploy dan secrets

1. Pasang Wrangler dan login dengan akun Cloudflare:

   ```sh
   npm install --global wrangler
   wrangler login
   ```

2. Ubah `GITHUB_REPO` di `wrangler.toml` menjadi `pemilik/nama-repo`.
3. Dari folder `worker/`, simpan secrets berikut:

   ```sh
   wrangler secret put TELEGRAM_BOT_TOKEN
   wrangler secret put WEBHOOK_SECRET
   wrangler secret put ALLOWED_CHAT_IDS
   wrangler secret put ALLOWED_USER_IDS
   wrangler secret put GITHUB_TOKEN_DISPATCH
   ```

   `ALLOWED_CHAT_IDS` wajib diisi dengan ID chat yang dipisah koma. `ALLOWED_USER_IDS` opsional; jika diisi, hanya user tersebut yang boleh memberi perintah. Buat `WEBHOOK_SECRET` acak dan simpan nilai yang sama untuk pendaftaran webhook Telegram. Token GitHub fine-grained hanya untuk repo ini dengan Actions: Read and write dan Contents: Read-only.

4. Buat KV untuk menyimpan cooldown dan kuota pemakai:

   ```sh
   wrangler kv namespace create UM_BOT_STATE
   ```

   Salin ID yang ditampilkan ke `worker/wrangler.toml`:

   ```toml
   [[kv_namespaces]]
   binding = "BOT_STATE"
   id = "ID_NAMESPACE_HASIL_PERINTAH"
   ```

   Tanpa binding tersebut, Worker menolak perintah yang memulai audit agar batas kuota tidak terlewati diam-diam.

5. Deploy:

   ```sh
   wrangler deploy
   ```

## Daftarkan webhook dan perintah Telegram

Gunakan URL Worker hasil deploy dan rahasia yang sama dengan `WEBHOOK_SECRET`:

```sh
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "content-type: application/json" \
  -d '{"url":"https://<worker-subdomain>.workers.dev/","secret_token":"<WEBHOOK_SECRET>"}'
```

Daftarkan menu BotFather dengan `setMyCommands`:

```sh
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setMyCommands" \
  -H "content-type: application/json" \
  -d '{"commands":[{"command":"cepat","description":"Cek semua situs dengan mode cepat"},{"command":"lengkap","description":"Cek semua situs dengan mode lengkap"},{"command":"penuh","description":"Crawl penuh UM (perlu konfirmasi)"},{"command":"um","description":"Tier 1, mode lengkap"},{"command":"fakultas","description":"Tier 2, mode cepat"},{"command":"lainnya","description":"Tier 3, mode cepat"},{"command":"cek","description":"Cek satu situs"},{"command":"status","description":"Lihat run aktif/terakhir"},{"command":"laporan","description":"Ringkasan laporan terakhir"},{"command":"help","description":"Daftar perintah"}]}'
```

Perintah tersedia: `/cepat`, `/lengkap`, `/penuh`, `/um`, `/fakultas`, `/lainnya`, `/cek <nama situs> [mode]`, `/status`, `/laporan`, dan `/help`. Setiap pengguna dibatasi 10 audit standar dan 1 crawl penuh per hari WIB, dengan jeda 60 detik antar-permintaan. Crawl penuh Telegram hanya memeriksa UM (Tier 1). Batas crawl penuh berlaku per pengguna; beberapa anggota tim masih dapat meminta audit masing-masing. Worker juga menolak permintaan baru jika ada run `queued` atau `in_progress`.

## Tes

```sh
node test.js
```
