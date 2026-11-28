# Aishu portfolio

Situs statis + panel admin. Semua teks, server, dan gambar disimpan di
`data/site.json`. Panel di `/serverupload/udiot/` mengedit file itu lewat
GitHub API, lalu Netlify/Vercel deploy otomatis.

## Alur singkat

```
Panel admin  ──commit──>  GitHub repo  ──auto deploy──>  Netlify / Vercel
     │                         │
     └── baca/tulis ───────────┘
                               └── data/site.json dibaca semua halaman
```

Satu kali Simpan = satu commit. Situs live update dalam ~30–60 detik.

## 1. Deploy

### Netlify

1. Netlify → **Add new site** → **Import an existing project** → pilih repo
   `AishuT3nkai/aishu-portof`.
2. Build command: **kosongkan**. Publish directory: **`.`**.
3. Deploy.
4. **Site settings → Environment variables** → tambah:
   - Key: `DISCORD_WEBHOOK_URL`
   - Value: URL webhook Discord (ada di file `.env` di folder ini).
5. **Deploys → Trigger deploy → Deploy site** supaya env var kebaca.

`netlify.toml` sudah mengatur publish, functions, redirect `/api/message`,
dan header noindex untuk panel.

### Vercel

1. Vercel → **Add New → Project** → import repo yang sama.
2. Framework preset: **Other**. Build command: **kosongkan**.
   Output directory: biarkan default.
3. Deploy.
4. **Project → Settings → Environment Variables** → tambah
   `DISCORD_WEBHOOK_URL` = URL webhook.
5. **Deployments → Redeploy**.

`vercel.json` sudah mengatur header dan durasi function.

> Penting: situs live harus deploy **dari repo GitHub ini**. Kalau kamu
> upload manual / drag & drop, commit dari panel nggak akan mengubah situs live.

## 2. Masuk panel

Buka:

```
https://<domain-kamu>/serverupload/udiot/
```

Sekali saja, bikin token GitHub:

1. Buka <https://github.com/settings/personal-access-tokens/new>.
2. Token name: `aishu-portof-admin`. Expiration: sesukamu.
3. Repository access → **Only select repositories** → `aishu-portof`.
4. Repository permissions → **Contents: Read and write**.
5. Generate → copy → tempel di panel → **Sambungkan**.

Token cuma disimpan di browser itu (localStorage kalau "Ingat di perangkat ini"
dicentang, sessionStorage kalau tidak). Panel nggak pernah mengirim token ke
mana-mana selain `api.github.com`.

## 3. Edit konten

Tab **Teks**:

- Brand, avatar, footer
- Home: sapaan, nama, intro, tombol, kartu
- About: paragraf, skill, bahasa, journey
- Kartu kontak di halaman Servers
- Teks form pesan
- Judul/deskripsi SEO tiap halaman

Tab **Server**:

- Tambah / hapus / urutkan server
- Nama, deskripsi, link invite, badge
- Tombol "Tampilkan" untuk sembunyikan tanpa menghapus

Tab **Pesan**:

- Cek apakah webhook sudah aktif
- Kirim pesan tes ke Discord

Cara simpan:

- **Simpan** (atau `Ctrl+S`) = commit sekarang.
- **Auto-save** (default nyala) = commit 4 detik setelah kamu berhenti ngetik.
- Kalau koneksi putus, draft disimpan di HP. Saat buka lagi, muncul
  "Pulihkan / Buang".

Gambar yang di-upload otomatis dikecilkan:

- Avatar: 512px, dipotong kotak
- Badge server: 256px, dipotong kotak
- Gambar share (OG): 1200×630

File gambar masuk ke `assets/uploads/`.

## 4. Pesan dari pengunjung

Form ada di halaman **Servers** (`/servers/#message`).

- Pesan dikirim ke channel Discord lewat webhook.
- Webhook disimpan di environment variable `DISCORD_WEBHOOK_URL`, **bukan**
  di kode. Browser pengunjung nggak pernah lihat URL webhook.
- Batas: 1 pesan per menit per pengunjung (client) + per IP (server).
- Ada honeypot untuk bot.
- Isi pesan nggak disimpan di repo. Baca di Discord.

Ganti channel: bikin webhook baru di Discord, update env var, redeploy.

## 5. Keamanan

- **Rotate webhook**: URL webhook ini pernah ditulis di chat. Sebaiknya
  regenerate di Discord (Edit Webhook → Regenerate), lalu update `.env` dan
  env var di hosting.
- `.env` sudah masuk `.gitignore`. Jangan pernah commit isinya.
- Kalau deploy manual, jangan upload `.env`.
- Token GitHub: pakai fine-grained, cuma repo ini, cuma Contents read/write.
  Kalau token bocor, revoke di GitHub.
- Panel `noindex` + `robots.txt` disallow, tapi tetap bisa dibuka siapa saja.
  Yang melindungi cuma token. Jangan taruh data rahasia di `site.json`.

## Struktur file

```
index.html                  Home
about/index.html            About
servers/index.html          Servers + form pesan
data/site.json              SEMUA konten (diedit panel)
js/content.js               Baca site.json → isi halaman
js/message.js               Form pesan → /api/message
js/bg.js                    Background WebGL
css/site.css                Style situs
css/admin.css               Style panel

serverupload/udiot/         Panel admin
  index.html
  admin.js

lib/message-core.js         Logic form pesan (dipakai Netlify & Vercel)
netlify/functions/message.js  Wrapper Netlify
api/message.js              Wrapper Vercel
netlify.toml                Config Netlify
vercel.json                 Config Vercel
robots.txt
.env                        Webhook lokal (JANGAN commit)
.env.example                Contoh
```

## Troubleshooting

| Gejala | Penyebab / solusi |
| --- | --- |
| Panel bilang 401 | Token salah/expired. Bikin token baru. |
| Panel bilang 403 | Token nggak punya Contents: Read and write. |
| Panel bilang 404 | Repo/branch salah, atau token nggak punya akses. |
| Panel bilang 409 | Ada commit lain. Tekan Simpan lagi. |
| Simpan sukses tapi situs belum berubah | Tunggu deploy Netlify/Vercel selesai (~1 menit), atau cek deploy log. |
| Form bilang "not set up yet" | `DISCORD_WEBHOOK_URL` belum di-set / belum redeploy. |
| Tab Pesan merah | `/api/message` belum aktif. Pastikan deploy dari repo ini, bukan upload manual. |
| Pesan nggak masuk Discord | Webhook dihapus/regenerate. Bikin webhook baru, update env var. |
| Pesan tes kena "wait 60s" | Rate limit. Tunggu 1 menit. |

## Tes lokal (opsional)

Situs statis:

```bash
npx serve .
```

Function Netlify/Vercel butuh CLI masing-masing:

```bash
netlify dev
# atau
vercel dev
```

Tanpa function, form pesan akan menampilkan pesan error, tapi halaman lain
tetap jalan.
