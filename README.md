# BongkarLabel

Aplikasi web untuk **membongkar label kemasan makanan** langsung dari foto. Arahkan kamera ke komposisi dan tabel gizi, lalu BongkarLabel menunjukkan berapa gula & natrium yang sebenarnya kamu konsumsi, apakah gulanya **dipecah ke beberapa nama** supaya tidak tampil di urutan pertama, dan produk pengganti yang lebih baik.

Tema: **Kesehatan** · Kategori: Web/Mobile Apps (PWA, bisa dipasang di HP).

## Fitur utama

- **Scan foto label** (1–6 foto dari produk yang sama). Angka dibaca vision AI, lalu dicek satuannya, porsinya, dan konflik antar kolom secara deterministik.
- **Deteksi gula yang dipecah** (_sugar splitting_). Semua sumber gula di komposisi digabung, lalu dicek apakah gabungannya mengalahkan bahan pertama.
- **Ringkasan cepat**: total gula/natrium satu kemasan, setara berapa sendok teh, dan persentase dari batas harian di profil kamu.
- **Pilihan pengganti**: produk sejenis yang gulanya lebih rendah, protein ≥, dan harga tidak lebih mahal (Pareto). Seluruh penyaringannya dijalankan di MongoDB.
- **Tanya Nara**: chat untuk pertanyaan lanjutan. Semua angka di jawaban diambil dari perhitungan server, bukan karangan AI.
- **Kamus bahan** (7.279 entri), **riwayat pribadi**, **profil kesehatan** (alergi, batas gula/natrium), akun opsional.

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

Kunci Gemini bisa dibuat gratis di Google AI Studio. Isi `GEMINI_API_KEY` dan `GEMINI_MODEL` di `.env`. Sebagai alternatif, endpoint kompatibel OpenAI bisa dipakai lewat `NINE_ROUTER_BASE_URL` + `NINE_ROUTER_API_KEY` (lihat `.env.example`).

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

1. Filter: kategori sama, ukuran saji sama, harga dari sumber ritel, gula ≤ 75% produk asal, protein ≥ produk asal.
2. Kemiripan bahan pakai **Jaccard** (`$setIntersection` / `$setUnion`) dengan ambang ≥ 0,35.
3. `$lookup` membuang kandidat yang **didominasi** kandidat lain (lebih mahal, lebih manis, dan proteinnya lebih sedikit sekaligus).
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

BongkarLabel membantu membaca label, **bukan alat diagnosis medis**. Vision AI bisa salah baca, jadi selalu cocokkan angka dengan kemasan. Data yang tidak tercantum dibiarkan kosong, tidak dianggap nol. Lima contoh analisis bersifat ilustratif, bukan klaim tentang merek nyata.
