# NutriLens

Aplikasi web untuk **membongkar label kemasan makanan** langsung dari foto. Arahkan kamera ke komposisi dan tabel gizi, lalu NutriLens menunjukkan berapa gula & natrium yang sebenarnya kamu konsumsi, apakah gulanya **dipecah ke beberapa nama** supaya tidak tampil di urutan pertama, dan produk pengganti yang lebih baik.

Tema: **Kesehatan** · Kategori: Web/Mobile Apps (PWA, bisa dipasang di HP).

**Demo online langsung (siap coba di browser/HP):** <https://nutri-lens-eight-zeta.vercel.app>

## Panduan cepat untuk juri

Juri dapat langsung mencoba demo online di **<https://nutri-lens-eight-zeta.vercel.app>** (1 klik masuk sebagai tamu, tanpa daftar, database & AI vision sudah aktif), atau menjalankan secara lokal via Docker di bawah ini (±20 menit, sebagian besar untuk build pertama).

### 1. Siapkan

- **Docker Desktop** (Windows/macOS) atau Docker Engine + Compose (Linux), dalam keadaan menyala.
- Ruang disk kosong **±5 GB** dan koneksi internet (untuk mengunduh image Node & MongoDB).
- Tidak perlu memasang Node.js atau MongoDB sendiri, dan **tidak perlu kunci AI** untuk mencoba fitur utama.

### 2. Jalankan

```sh
git clone https://github.com/Stevyussz/NutriLens.git
cd NutriLens
cp .env.example .env          # Windows (Command Prompt): copy .env.example .env
docker compose up --build
```

Build pertama memakan waktu **±10–15 menit**. Aplikasi siap saat log menampilkan `Ready` dari service `app`. Buka **<http://localhost:3000>**.

Database terisi otomatis oleh service `seeder` (katalog 7.899 produk dan kamus 7.277 bahan), jadi tidak ada langkah impor manual.

### 3. Coba (±5 menit, tanpa kunci AI)

1. Di beranda, klik **Mulai scan label**. Anda masuk sebagai **tamu** tanpa perlu daftar.
2. Di halaman **Scan label**, buka tab **Contoh analisis** dan pilih salah satu produk. Lihat:
   - **ringkasan**: total gula/natrium satu kemasan, setara sendok teh, dan persentase batas harian;
   - **gula yang dipecah**: nama-nama gula di komposisi yang digabung menjadi satu, beserta urutannya;
   - **pilihan pengganti**: produk sejenis yang lebih rendah gula, dibandingkan per 100 g.
3. Buka tab **Teks label** dan tempel contoh ini, lalu analisis. Tanpa kunci AI, teks dibaca parser lokal yang butuh satu field per baris:

   ```text
   Nama: Sereal Contoh
   Kategori: SEREAL_SARAPAN
   Sajian: 30 g
   Energi: 120 kkal
   Gula: 9 g
   Protein: 2 g
   Natrium: 95 mg
   Lemak jenuh: 0,5 g
   Serat: 1,5 g
   Komposisi: tepung gandum utuh, gula, sirup glukosa, fruktosa, dekstrosa, minyak nabati, garam
   ```

   "Tepung gandum utuh" ada di urutan pertama, tetapi empat sumber gula (gula, sirup glukosa, fruktosa, dekstrosa) kalau digabung diperkirakan ±63% berat, dua kali lipat bahan pertama (±31%). NutriLens menandainya sebagai **gula yang dipecah**.

4. Menu **Kamus bahan**: cari misalnya `sirup glukosa` atau `maltodekstrin`.
5. Menu **Profil saya**: ubah batas gula harian, lalu ulangi analisis; persentase di ringkasan ikut berubah.
6. Menu **Riwayat**: hasil analisis sebelumnya tersimpan per pengguna.

### 3b. Coba fitur AI (scan foto & Tanya Nara)

**Scan foto label** dan jawaban lengkap **Tanya Nara** butuh kunci AI. Tanpa kunci, aplikasi tetap berjalan dan menampilkan pesan yang jelas, bukan error. Kunci Gemini bisa dibuat **gratis** dalam ±1 menit, tanpa kartu kredit:

1. Buka [Google AI Studio → API keys](https://aistudio.google.com/apikey), masuk dengan akun Google, lalu klik **Create API key**.
2. Tempel kuncinya di `.env`: `GEMINI_API_KEY=kunci-anda` (biarkan `GEMINI_MODEL=gemini-2.5-flash`).
3. Terapkan dengan `docker compose up -d`. Compose membuat ulang service `app` dengan kunci baru; data tidak hilang.

Lalu di **Scan label → Foto kemasan**, unggah foto kemasan sungguhan (tabel gizi + komposisi), atau pakai foto label sintetis yang angka aslinya sudah diketahui, supaya hasil bacaan AI bisa dicocokkan:

| File                               | Angka di label                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `tests/fixtures/per-serving.png`   | per sajian 30 g: energi 140 kkal, gula 12 g, protein 3 g, natrium 90 mg                                       |
| `tests/fixtures/per-100-comma.png` | tabel **per 100 g** (sajian 25 g), gula 25 g → NutriLens harus mengonversinya jadi **6,25 g gula per sajian** |

Setelah hasil keluar, buka **Tanya Nara** dan tanyakan misalnya _"Aman nggak buat penderita diabetes?"_ atau _"Kenapa gulanya dianggap dipecah?"_. Angka di jawaban selalu diambil dari perhitungan server, AI hanya menyusun kalimatnya.

### 4. Jalankan tes

Tes unit tidak butuh database maupun Docker, cukup **Node.js 22**:

```sh
npm ci
npm run typecheck   # TypeScript strict, hasil yang diharapkan: tanpa error
npm test            # 87 unit test, hasil yang diharapkan: pass 87, fail 0
```

Tes API dan tes browser butuh aplikasi yang sedang berjalan (langkah 2):

```sh
npm run test:api
npx playwright install chromium && npm run test:browser
```

### 5. Kalau ada kendala

| Gejala                                   | Solusi                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Port 3000 sudah dipakai                  | Di `.env` ubah `APP_PORT=3100` **dan** `APP_ORIGIN=http://localhost:3100`, lalu buka port itu |
| Tombol tidak bereaksi / ditolak "Origin" | Buka alamat yang **persis sama** dengan `APP_ORIGIN` (`localhost`, bukan `127.0.0.1`)         |
| Halaman belum bisa dibuka setelah `up`   | Tunggu `seeder` selesai mengisi data (`docker compose logs -f seeder`)                        |
| Ingin mengulang dari awal                | `docker compose down -v` lalu `docker compose up --build`                                     |
| Build gagal karena disk penuh            | Kosongkan ruang disk, lalu `docker builder prune` dan ulangi                                  |

### Peta kode untuk aspek penilaian

| Aspek               | Lihat di                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Logika code         | `src/core/algorithms/sugar-splitting.ts` (deteksi gula dipecah), `nutrition-scorer.ts`, `nova-classifier.ts`                 |
| Penggunaan database | `src/core/db/pareto-aggregation.ts` (`$setIntersection`, `$lookup`, `$facet`), `src/core/db/collections.ts` (index & TTL)    |
| Keamanan aplikasi   | `src/core/security/` (sesi, password scrypt, rate limit, validasi file, cek Origin), lihat juga bagian [Keamanan](#keamanan) |
| Easy development    | `docker compose up --build` satu perintah, seed otomatis, `Makefile`                                                         |
| User interface      | `src/components/scanner/` (halaman scan & hasil), `src/app/(dashboard)/`                                                     |
| Pengujian           | `tests/` (unit), `tests/api/`, `tests/browser/` (Playwright)                                                                 |

## Fitur utama

- **Scan foto label** (1–6 foto dari produk yang sama). Angka dibaca vision AI, lalu dicek satuannya, porsinya, dan konflik antar kolom secara deterministik.
- **Deteksi gula yang dipecah** (_sugar splitting_). Semua sumber gula di komposisi digabung, lalu dicek apakah gabungannya mengalahkan bahan pertama.
- **Ringkasan cepat**: total gula/natrium satu kemasan, setara berapa sendok teh, dan persentase dari batas harian di profil kamu.
- **Pilihan pengganti**: produk sejenis yang gulanya lebih rendah, protein ≥, dan harga tidak lebih mahal (Pareto). Seluruh penyaringannya dijalankan di MongoDB.
- **Tanya Nara**: chat untuk pertanyaan lanjutan. Semua angka di jawaban diambil dari perhitungan server, bukan karangan AI.
- **Kamus bahan** (7.277 entri), **riwayat pribadi**, **profil kesehatan** (alergi, batas gula/natrium), akun opsional.

## Menjalankan aplikasi

### Cara cepat (Docker)

```sh
cp .env.example .env      # isi GEMINI_API_KEY kalau mau pakai scan foto
docker compose up --build
```

Buka <http://localhost:3000>. MongoDB 8 dan data awal (katalog 7.899 produk + kamus) terisi otomatis lewat service `seeder`.

### Tanpa Docker

Butuh **Node.js 22** dan **MongoDB 8**.

```sh
npm ci
cp .env.example .env
npm run db:seed
npm run dev
```

### Soal kunci AI (penting)

| Fitur                                                       | Tanpa kunci AI                                 | Dengan `GEMINI_API_KEY` |
| ----------------------------------------------------------- | ---------------------------------------------- | ----------------------- |
| Contoh analisis, form label lengkap, kamus, riwayat, profil | ✅                                             | ✅                      |
| Teks label (format `Nama: …` per baris)                     | ✅ parser lokal                                | ✅ dibaca AI            |
| **Scan foto label**                                         | ❌ muncul pesan "Nara belum bisa melihat foto" | ✅                      |
| Tanya Nara                                                  | jawaban fakta dasar                            | ✅ jawaban kontekstual  |

Kunci Gemini bisa dibuat gratis di Google AI Studio. Isi `GEMINI_API_KEY` dan `GEMINI_MODEL` di `.env`. Sebagai alternatif, endpoint kompatibel OpenAI (seperti 9Router ter-hosting di `https://ai.eterverse.my.id/v1`) bisa dipakai lewat `NINE_ROUTER_BASE_URL` + `NINE_ROUTER_API_KEY` (lihat `.env.example`).

### Variabel lingkungan

| Nama                             | Fungsi                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`, `MONGODB_DB`      | Koneksi database                                                                                  |
| `APP_ORIGIN`                     | Alamat yang dibuka browser, harus sama persis (termasuk port). Dipakai untuk cek Origin anti-CSRF |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Provider vision AI                                                                                |
| `SESSION_SECURE`                 | `true` kalau sudah HTTPS                                                                          |
| `TRUST_PROXY`                    | `true` hanya kalau jalan di belakang reverse proxy yang menimpa header `X-Forwarded-For`          |
| `APP_PORT`, `APP_BIND`           | Port & interface di host (Docker)                                                                 |

## Arsitektur

```text
Browser (kamera, PWA)
  │  cookie HttpOnly, cek Origin, batas ukuran body
  ▼
Next.js 15 Route Handlers (src/app/api)
  ├─ /api/extract ──► sharp (putar, kecilkan, JPEG) ──► vision AI ──► validasi Zod
  │                    └─ cek satuan/porsi/konflik, maks. 1x baca ulang
  ├─ /api/scan ─────► kamus bahan ($in) ─► sugar splitting + NOVA
  │                    └─ MongoDB: filter kandidat ─► Jaccard ─► dominasi Pareto ($lookup)
  │                    └─ MongoDB $facet: persentil gula/natrium
  ├─ /api/ask-nara ─► fakta dari server ─► AI hanya menyusun kalimat
  └─ /api/history ──► riwayat per pengguna (maks. 100)
  ▼
MongoDB 8 (users, sessions, products, chemical_dictionary, scan_history, scan_caches, …)
```

Struktur folder:

| Folder                | Isi                                                        |
| --------------------- | ---------------------------------------------------------- |
| `src/app`             | Halaman & API (App Router)                                 |
| `src/components`      | Komponen React (`scanner/` = halaman scan & hasil)         |
| `src/core/algorithms` | Sugar splitting, skor gizi                                 |
| `src/core/ai`         | Pembacaan foto, kontrak output AI, kebijakan retry         |
| `src/core/db`         | Koneksi, index, seed, query agregasi                       |
| `src/core/security`   | Sesi, password, rate limit, validasi upload                |
| `tests`               | Unit test (`node:test`), tes API, tes browser (Playwright) |
| `data`                | Snapshot katalog, kamus, harga                             |
| `docs`                | Dokumentasi teknis & catatan QA                            |

### Algoritma sugar splitting

Label hanya mencantumkan **urutan** bahan, bukan beratnya. Jadi berat tiap bahan diperkirakan dari posisinya. Untuk `n` bahan dengan `α = 1,6`:

```text
D = Σ (n − i)^α
perkiraanBerat[i] = (n − i)^α / D × 100%
```

Persentase yang tertulis di label (misal "gula 12%") selalu menggantikan perkiraan. Semua bahan berkategori sumber gula dijumlahkan. **Splitting terdeteksi** kalau ada ≥ 2 sumber gula dan gabungannya lebih besar dari perkiraan bahan pertama.

Ini model posisi, bukan berat terukur dan bukan bukti kecurangan. Batasan ini ditampilkan juga di aplikasi.

### Pilihan pengganti (MongoDB)

1. Filter: kategori sama, dibandingkan adil per 100 g (gula <= 75% produk asal dan protein >= produk asal), dengan harga bersumber ritel atau perkiraan per sajian yang dilabeli eksplisit.
2. Kemiripan bahan pakai **Jaccard** (`$setIntersection` / `$setUnion`) dengan ambang >= 0,35.
3. `$lookup` membuang kandidat yang **didominasi** kandidat lain per 100 g (lebih mahal, lebih manis, dan proteinnya lebih sedikit sekaligus).
4. `$facet` menghitung persentil gula & natrium produk dibanding populasi kategorinya.

## Keamanan

- Sesi: token acak 256-bit, yang disimpan di DB hanya hash SHA-256-nya, kedaluwarsa 24 jam (index TTL).
- Password: scrypt + salt, dibandingkan dengan `timingSafeEqual`.
- Semua request yang mengubah data wajib lolos cek **Origin**, sebagai pengganti token CSRF.
- Body request dibatasi sebelum di-parse. Upload gambar dicek signature-nya, lalu didekode ulang oleh `sharp`.
- Rate limit per pengguna untuk scan/AI, per IP + per email untuk login.
- Isi foto & teks label dianggap data tidak tepercaya. Prompt AI menolak instruksi yang tertulis di kemasan.

## Pengujian

```sh
npm run typecheck   # TypeScript strict
npm test            # unit test
npm run test:api    # tes API (butuh app jalan + MongoDB)
npx playwright install chromium && npm run test:browser
```

## Dokumentasi lanjutan

- [Cakupan & batas data](docs/DATA_COVERAGE.md) · [Pembaruan data otomatis](docs/DATA_REFRESH.md)
- [Validasi OCR / vision](docs/OCR_VALIDATION.md) · [Deploy ke Vercel](docs/DEPLOY_VERCEL.md)
- [Catatan QA](docs/qa/) · [Catatan pengembangan (arsip)](docs/catatan-pengembangan.md)

## Batasan

NutriLens membantu membaca label, **bukan alat diagnosis medis**. Vision AI bisa salah baca, jadi selalu cocokkan angka dengan kemasan. Data yang tidak tercantum dibiarkan kosong, tidak dianggap nol. Lima contoh analisis bersifat ilustratif, bukan klaim tentang merek nyata.
