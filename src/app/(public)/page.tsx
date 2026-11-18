import Link from "next/link";
import Image from "next/image";
import { Camera, FileText, FileCheck2, ScanLine, Plus } from "lucide-react";
import { StartAnalysis } from "@/components/start-analysis";
import { Dialog, DialogTrigger, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/core/security/session";
import { HttpError } from "@/core/security/http";
import { LensMark } from "@/components/lens-mark";
import { NaraMascot } from "@/components/brand/nara-mascot";

// Nama-nama sumber gula dari kamus kurasi (src/core/db/dictionary-data.ts), untuk pita berjalan di bawah hero.
const SUGAR_NAMES = [
  "sukrosa",
  "sirup glukosa",
  "dekstrosa",
  "fruktosa",
  "maltosa",
  "madu",
  "gula aren",
  "sirup jagung tinggi fruktosa",
  "gula invert",
  "molase",
  "sirup malt",
  "gula tebu",
  "konsentrat jus buah",
  "sirup beras",
];

export default async function Home() {
  let registered = false;
  try {
    registered = (await requireUser()).role === "USER";
  } catch (error) {
    if (!(error instanceof HttpError && error.status === 401)) throw error;
  }
  return (
    <div className="landing-page">
      <div className="landing-opening">
        <header className="landing-header landing-width">
          <Link href="/" className="wordmark">
            <LensMark />
            NutriLens
          </Link>
          <nav aria-label="Navigasi beranda">
            <a href="#cara-baca">Cara membaca label</a>
            <Link
              href={registered ? "/security-profile" : "/login"}
              className="landing-login"
            >
              {registered ? "Profil saya" : "Masuk"}
            </Link>
          </nav>
        </header>
        <main id="main">
          <section
            className="landing-hero landing-width"
            aria-labelledby="home-title"
          >
            <div className="landing-hero-copy">
              <p className="landing-eyebrow">
                <span aria-hidden className="eyebrow-dot" />
                Pembaca label pangan berbahasa Indonesia
              </p>
              <h1 id="home-title">
                Foto labelnya.
                <br />
                <span className="hero-mark">Kenali isinya.</span>
              </h1>
              <p className="landing-intro">
                Foto komposisi dan tabel gizinya. Periksa hasil baca, lalu lihat
                ringkasan sesuai kebutuhan Anda.
              </p>
              <div className="landing-actions">
                <div className="landing-scan-action">
                  <ScanLine size={30} aria-hidden />
                  <StartAnalysis label="Mulai scan label" />
                </div>
                <a href="#cara-baca" className="landing-how-action">
                  Cara kerjanya
                </a>
              </div>
              <ul className="landing-trust" aria-label="Sekilas">
                <li>Tanpa membuat akun</li>
                <li>7.277 bahan di kamus</li>
                <li>7.899 produk pembanding</li>
              </ul>
            </div>
            <figure className="hero-visual">
              <div className="hero-frame">
                <Image
                  src="/assets/story/label-lens.webp"
                  alt="Ilustrasi komposisi sereal: sukrosa, sirup glukosa, dekstrosa dan madu ditandai kuning sebagai sumber gula."
                  width={1200}
                  height={790}
                  priority
                  sizes="(max-width: 900px) 92vw, 46vw"
                />
                <span className="hero-scanline" aria-hidden />
              </div>
              <div className="hero-chip hero-chip-split" aria-hidden>
                <small>Gula dipecah</small>
                <strong>4 nama → urutan #1</strong>
              </div>
              <div className="hero-chip hero-chip-sugar" aria-hidden>
                <strong>18 g</strong>
                <small>gula / sajian · 36% batas harian</small>
                <span className="hero-meter">
                  <span style={{ width: "36%" }} />
                </span>
              </div>
              <NaraMascot mood="wave" size={150} className="hero-nara" />
              <figcaption>Contoh ilustratif, bukan hasil scan.</figcaption>
            </figure>
          </section>
          <div className="sugar-ribbon" aria-label="Nama lain untuk gula">
            <div className="sugar-ribbon-track">
              {[0, 1].map((copy) => (
                <ul key={copy} aria-hidden={copy === 1 || undefined}>
                  {SUGAR_NAMES.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
          <section
            className="landing-example"
            aria-labelledby="label-example-title"
          >
            <div className="landing-width">
              <div className="landing-split">
                <div className="reveal">
                  <p className="section-kicker">Masalahnya</p>
                  <h2 id="label-example-title">
                    Satu label. Beberapa nama untuk gula.
                  </h2>
                  <p className="ingredient-index-intro">
                    Gula, dekstrosa, dan madu sama-sama sumber gula. Banyaknya
                    nama bukan ukuran gram gula, tetapi kalau dipecah, gula bisa
                    tidak tampil di urutan pertama komposisi.
                  </p>
                  <div className="ingredient-index">
                    {[
                      ["/assets/plates/wheat.png", "Gandum utuh"],
                      ["/assets/plates/sugar.png", "Gula"],
                      ["/assets/plates/dextrose.png", "Dekstrosa"],
                      ["/assets/plates/honey.png", "Madu"],
                    ].map(([id, label]) => (
                      <div className="ingredient-index-item" key={id}>
                        <Image
                          src={id}
                          alt=""
                          width={230}
                          height={110}
                          sizes="(max-width: 520px) 40vw, 180px"
                        />
                        <strong>{label}</strong>
                      </div>
                    ))}
                  </div>
                </div>
                <figure className="story-card reveal">
                  <Image
                    src="/assets/story/sugar-rank.webp"
                    alt="Ilustrasi grafik urutan bahan: setelah digabung, gula menjadi balok tertinggi di urutan pertama, di atas gandum."
                    width={1000}
                    height={523}
                    sizes="(max-width: 900px) 92vw, 44vw"
                  />
                  <figcaption>
                    <strong>Digabung, gula naik ke urutan #1.</strong>
                    Berat tiap bahan diperkirakan dari urutannya di label.
                  </figcaption>
                </figure>
              </div>
              <p className="ingredient-index-note">
                Contoh ilustratif, bukan hasil scan.
              </p>
              <section
                id="cara-baca"
                className="landing-steps"
                aria-labelledby="steps-title"
              >
                <p className="section-kicker">Cara kerjanya</p>
                <h2 id="steps-title">Dari foto, jadi lebih paham.</h2>
                <ol>
                  <li className="reveal">
                    <span className="step-number" aria-hidden>
                      01
                    </span>
                    <Camera aria-hidden />
                    <div>
                      <h3>1. Foto</h3>
                      <p>
                        Ambil foto komposisi dan tabel gizi pada kemasan produk.
                      </p>
                    </div>
                  </li>
                  <li className="reveal">
                    <span className="step-number" aria-hidden>
                      02
                    </span>
                    <FileText aria-hidden />
                    <div>
                      <h3>2. Periksa</h3>
                      <p>
                        Lihat hasil baca bahan dan informasi gizi dari label
                        Anda.
                      </p>
                    </div>
                  </li>
                  <li className="reveal">
                    <span className="step-number" aria-hidden>
                      03
                    </span>
                    <FileCheck2 aria-hidden />
                    <div>
                      <h3>3. Pahami</h3>
                      <p>
                        Dapatkan ringkasan sesuai kebutuhan Anda sebelum
                        membeli.
                      </p>
                    </div>
                  </li>
                </ol>
              </section>
            </div>
          </section>
          <section className="landing-story" aria-labelledby="story-title">
            <div className="landing-width landing-story-grid">
              <figure className="story-card story-card-tilt reveal">
                <Image
                  src="/assets/story/front-claim.webp"
                  alt="Ilustrasi kotak sereal bertuliskan Mengandung gandum utuh, dengan pembeli yang bertanya: benarkah?"
                  width={1000}
                  height={613}
                  sizes="(max-width: 900px) 92vw, 40vw"
                />
              </figure>
              <div className="reveal">
                <p className="section-kicker">Di depan rak</p>
                <h2 id="story-title">
                  Klaim ada di depan.
                  <br />
                  Jawabannya di belakang.
                </h2>
                <p>
                  Kemasan bisa menonjolkan &ldquo;gandum utuh&rdquo; sementara
                  komposisinya memuat beberapa sumber gula. NutriLens membaca
                  bagian belakang untuk Anda: komposisi, tabel gizi, dan batas
                  harian di profil.
                </p>
              </div>
              <div className="reveal landing-story-copy-2">
                <h3>Tulisan kecil, keputusan cepat.</h3>
                <p>
                  Foto 1–6 sisi kemasan. Angka yang tidak tercantum tetap
                  kosong, tidak dianggap nol, dan pilihan pengganti dibandingkan
                  per 100 g.
                </p>
              </div>
              <figure className="story-card reveal">
                <Image
                  src="/assets/story/shelf.webp"
                  alt="Ilustrasi pembeli memicingkan mata membaca label di depan rak minimarket yang penuh kemasan."
                  width={1000}
                  height={563}
                  sizes="(max-width: 900px) 92vw, 40vw"
                />
              </figure>
            </div>
          </section>
          <section className="landing-nara" aria-labelledby="nara-title">
            <div className="landing-width landing-nara-grid">
              <div className="landing-nara-stage reveal">
                <NaraMascot mood="happy" size={240} />
              </div>
              <div className="reveal">
                <p className="section-kicker">Kenalan dengan Nara</p>
                <h2 id="nara-title">
                  Teman baca label
                  <br />
                  yang tidak mengarang angka.
                </h2>
                <p className="landing-nara-intro">
                  Nara menjelaskan hasil scan dengan bahasa sehari-hari. Semua
                  angka di jawabannya diambil dari perhitungan server; Nara
                  hanya menyusun kalimatnya.
                </p>
                <div className="nara-chat" aria-label="Contoh percakapan">
                  <p className="nara-chat-user">
                    Kenapa gulanya dianggap dipecah?
                  </p>
                  <p className="nara-chat-nara">
                    Ada empat nama sumber gula di komposisinya: sukrosa, sirup
                    glukosa, dekstrosa dan madu. Kalau digabung, perkiraan
                    beratnya mengalahkan gandum di urutan pertama.
                  </p>
                  <small>Contoh percakapan, bukan hasil scan.</small>
                </div>
              </div>
            </div>
          </section>
          <div className="landing-continuation">
            <section
              className="landing-details landing-width"
              aria-labelledby="beyond-title"
            >
              <h2 id="beyond-title">
                Ringkas saat memilih.
                <br />
                Rinci saat diperlukan.
              </h2>
              <div className="landing-detail-list">
                <details>
                  <summary>
                    Kenali bahan dan nama lainnya
                    <Plus aria-hidden />
                  </summary>
                  <p>
                    Cari nama lain gula, kode INS dan E-number. Kamus bahan
                    memakai taksonomi Open Food Facts dengan tautan sumber. Nama
                    atau kode bahan saja bukan bukti bahwa bahan tersebut
                    berbahaya.
                  </p>
                </details>
                <details>
                  <summary>
                    Sesuaikan dengan kebutuhan Anda
                    <Plus aria-hidden />
                  </summary>
                  <p>
                    Atur batas gula, natrium, alergi dan kondisi yang ingin Anda
                    perhatikan. Profil dimulai tanpa asumsi kondisi medis. Hasil
                    tersimpan di riwayat untuk dibaca kembali, dengan profil
                    saat analisis dilakukan.
                  </p>
                </details>
                <details>
                  <summary>
                    Bandingkan pilihan yang tersedia
                    <Plus aria-hidden />
                  </summary>
                  <p>
                    Kandidat pembanding berasal dari kategori dan rasa yang
                    mirip. Periksa gizi, ukuran sajian dan biayanya; harga yang
                    belum terverifikasi ditandai sebagai estimasi. Data
                    komunitas tetap perlu dicocokkan dengan label kemasan.
                  </p>
                </details>
              </div>
            </section>
            <section className="landing-final landing-width">
              <div>
                <h2>
                  Label yang ada di tangan Anda,
                  <br />
                  mulai dari situ.
                </h2>
                <p>Siapkan bagian komposisi dan tabel gizinya.</p>
              </div>
              <NaraMascot mood="wave" size={130} className="final-nara" />
              <StartAnalysis />
            </section>
          </div>
        </main>
      </div>
      <footer className="landing-footer landing-width">
        <div>
          <strong>
            <LensMark />
            NutriLens
          </strong>
          <p>Baca komposisi. Putuskan sendiri.</p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="ghost">Data & privasi</Button>
          </DialogTrigger>
          <DialogContent
            title="Data & privasi"
            description="Apa yang diproses saat Anda memeriksa label."
          >
            <p>
              Anda dapat memeriksa label tanpa akun. Dalam mode ini, akses
              profil mengikuti sesi perangkat. Jika membuat akun, profil
              disimpan agar tersedia ketika Anda masuk kembali. Akses setiap
              perangkat berlaku maksimal 24 jam dan dapat diakhiri melalui
              Profil saya.
            </p>
            <p>
              Foto dan teks label diproses oleh layanan pembacaan yang
              terhubung. Jika AI diaktifkan, kiriman dapat diteruskan ke
              penyedia yang dikonfigurasi melalui 9Router atau Gemini. Gambar
              asli tidak disimpan dalam riwayat. Database menyimpan hasil label,
              profil, hash input dan sesi; cache analisis berlaku 24 jam.
            </p>
            <p>
              Kamus dan katalog memakai data komunitas Open Food Facts dengan
              tautan sumber. Periksa kembali label fisik. Harga tanpa bukti toko
              merupakan estimasi. Analisis membantu membaca label dan bukan
              diagnosis medis.
            </p>
          </DialogContent>
        </Dialog>
      </footer>
    </div>
  );
}
