"use client";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { requestApi } from "@/core/browser-api";
import {
  photoAlternativesSchema,
  type PhotoAlternative,
  type PhotoAlternatives,
} from "@/core/photo-alternatives-schema";
import { priceEstimateSchema } from "@/core/price-estimate-schema";
import type { PhotoReview } from "@/core/ai/vision-contract";
import { decimal, rupiah } from "@/core/utils";
import { Button } from "../ui/button";
/** Hook buat ngambil produk pengganti. Baru jalan kalau hasil scan udah kesimpen (punya historyId). */
export function usePhotoAlternatives(review: PhotoReview) {
  return useQuery({
    queryKey: [
      "photo-alternatives",
      review.historyId,
      review.nutrition,
      review.ingredientsText,
    ],
    enabled: Boolean(review.historyId),
    staleTime: 300000,
    retry: false,
    queryFn: () =>
      requestApi("/api/photo-alternatives", photoAlternativesSchema, {
        method: "POST",
        body: JSON.stringify({ historyId: review.historyId }),
      }),
  });
}
/** Ringkasan pembanding langsung di kartu utama — tampilkan data katalog dan/atau saran minimarket AI secara jelas. */
export function AlternativesHint({
  data,
  isPending,
  onOpen,
}: {
  data?: PhotoAlternatives;
  isPending?: boolean;
  onOpen: () => void;
}) {
  if (isPending) {
    return (
      <div className="alternatives-hint alternatives-hint-loading" role="status">
        <p>Mencari produk pembanding yang lebih rendah gula…</p>
      </div>
    );
  }
  if (!data) return null;
  const aiList = data.aiSuggestions ?? [];
  if (data.status === "ALLERGY_ALERT") {
    return (
      <div className="alternatives-hint">
        <p>{data.title}</p>
        <Button variant="ghost" onClick={onOpen}>
          Lihat hal yang perlu dihindari
        </Button>
      </div>
    );
  }
  if (!data.candidates.length && !aiList.length) return null;
  return (
    <div className="alternatives-preview" aria-label="Ringkasan produk pembanding">
      <div className="alternatives-preview-head">
        <strong>
          {data.candidates.length
            ? `Pilihan lebih rendah gula (${data.candidates.length} data katalog)`
            : `Alternatif lebih rendah gula di minimarket`}
        </strong>
        <Button variant="ghost" onClick={onOpen}>
          Lihat detail →
        </Button>
      </div>
      <ul className="alternatives-preview-list">
        {data.candidates.slice(0, 2).map((p) => (
          <li key={p.id} className="alt-preview-item">
            <div className="alt-preview-title">
              <strong>{p.brand ? `${p.brand} · ${p.name}` : p.name}</strong>
              <span className="alt-badge alt-badge-verified">
                −{decimal(p.reductionPercent)}% gula · katalog
              </span>
            </div>
            <p>
              {decimal(p.sugarGrams)} g gula dibanding{" "}
              {decimal(p.originalSugarGrams)} g pada {decimal(p.comparisonSize)}{" "}
              {p.unit}.
            </p>
          </li>
        ))}
        {aiList.slice(0, data.candidates.length ? 2 : 3).map((s, idx) => (
          <li key={`${s.brand}-${s.name}-${idx}`} className="alt-preview-item">
            <div className="alt-preview-title">
              <strong>{s.brand ? `${s.brand} · ${s.name}` : s.name}</strong>
              <span className="alt-badge alt-badge-ai">
                Saran AI · cek label di rak
              </span>
            </div>
            <p>
              <strong>{s.estimatedSugarRange}</strong> — {s.whyBetter}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
/** Harga satu pembanding, dicari otomatis kalau ukuran kemasannya diketahui. Kalau gagal ada tombol coba lagi. */
function AlternativePrice({
  candidate,
  historyId,
}: {
  candidate: PhotoAlternative;
  historyId: string;
}) {
  const price = useQuery({
    queryKey: ["alternative-price", historyId, candidate.id],
    enabled: candidate.packageQuantity !== null,
    staleTime: 900000,
    retry: false,
    queryFn: () =>
      requestApi("/api/photo-alternatives/price", priceEstimateSchema, {
        method: "POST",
        body: JSON.stringify({ historyId, candidateId: candidate.id }),
      }),
  });
  if (candidate.packageQuantity === null)
    return (
      <p className="muted">
        Harga belum dapat ditaksir: ukuran satu kemasan belum tersedia pada
        sumber.
      </p>
    );
  if (price.isPending)
    return (
      <p role="status">
        Menyiapkan estimasi harga untuk {decimal(candidate.packageQuantity)}{" "}
        {candidate.packageUnit}…
      </p>
    );
  if (price.isError)
    return (
      <p>
        Estimasi harga belum tersedia.{" "}
        <Button variant="ghost" onClick={() => price.refetch()}>
          Coba harga lagi
        </Button>
      </p>
    );
  const p = price.data;
  return (
    <div className="alternative-price">
      <p>
        {p.mode === "UNAVAILABLE"
          ? "Estimasi harga belum tersedia"
          : `${p.mode === "AI_ESTIMATE" ? "Perkiraan AI" : "Kisaran harga bersumber"}: ${rupiah(p.lowIdr!)}${p.lowIdr !== p.highIdr ? `–${rupiah(p.highIdr!)}` : ""} / ${p.packageText}`}
      </p>
      <details>
        <summary>Dasar harga & keterbatasan</summary>
        <p>{p.note}</p>
        {p.sources.map((s) => (
          <p key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer">
              Observasi {s.date} · {s.location}
            </a>
          </p>
        ))}
      </details>
    </div>
  );
}
/** Kartu satu produk pengganti: perbandingan gula, natrium, protein + sumber datanya. */
function Candidate({
  candidate: p,
  historyId,
}: {
  candidate: PhotoAlternative;
  historyId: string;
}) {
  return (
    <article className="alternative-row">
      <h3>{p.name}</h3>
      <p className="muted">{p.brand} · pembanding sejenis</p>
      <p>
        Gula pada label{" "}
        <strong>{decimal(p.reductionPercent)}% lebih sedikit</strong> pada
        ukuran yang sama.
      </p>
      <dl className="alternative-numbers">
        <div>
          <dt>
            Gula / {decimal(p.comparisonSize)} {p.unit}
          </dt>
          <dd>
            {decimal(p.sugarGrams)} g{" "}
            <span>dibanding {decimal(p.originalSugarGrams)} g</span>
          </dd>
        </div>
        <div>
          <dt>
            Natrium / {decimal(p.comparisonSize)} {p.unit}
          </dt>
          <dd>
            {p.sodiumMg === null
              ? "Belum tersedia"
              : `${decimal(p.sodiumMg)} mg`}
          </dd>
        </div>
      </dl>
      <AlternativePrice candidate={p} historyId={historyId} />
      <details>
        <summary>Kekurangan & sumber data</summary>
        {p.tradeoffs.map((t) => (
          <p key={t}>{t}</p>
        ))}
        <p>
          <a href={p.sourceUrl} target="_blank" rel="noreferrer">
            {p.sourceKind === "OWN_SCAN"
              ? "Foto di riwayatmu"
              : p.sourceKind === "LIVE_CATALOGUE"
                ? "Katalog internet"
                : "Katalog tersimpan"}{" "}
            · {new Date(p.sourceDate).toLocaleDateString("id-ID")}
          </a>
        </p>
        <p>
          Belum menjamin formula sama, bebas alergen, stok tersedia, atau lebih
          sehat dalam semua hal.
        </p>
      </details>
    </article>
  );
}
/** Tab "Pilihan pengganti" di hasil foto. Kalau belum ada pembanding yang cocok, dikasih langkah lanjut, bukan produk ngarang. */
export function AlternativesPanel({
  query,
  historyId,
  onScan,
}: {
  query: ReturnType<typeof usePhotoAlternatives>;
  historyId?: string;
  onScan: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  if (!historyId)
    return (
      <section
        ref={panel}
        tabIndex={-1}
        id="pilihan-pengganti"
        className="photo-detail"
      >
        <h2>Simpan hasil scan terlebih dahulu.</h2>
        <p>Rekomendasi memakai hasil dan profil yang tersimpan bersama scan.</p>
      </section>
    );
  if (query.isPending)
    return (
      <section
        ref={panel}
        tabIndex={-1}
        id="pilihan-pengganti"
        className="photo-detail"
      >
        <h2>Mencari pembanding yang sesuai</h2>
        <p role="status">
          Memeriksa jenis produk, ukuran dan sumber angka gizinya. Ringkasan
          hasil scan tetap bisa dibuka.
        </p>
      </section>
    );
  if (query.isError)
    return (
      <section
        ref={panel}
        tabIndex={-1}
        id="pilihan-pengganti"
        className="photo-detail"
      >
        <h2>Pembanding belum berhasil dimuat.</h2>
        <p>
          Hasil scan tetap tersedia. Coba lagi atau foto label produk lain di
          rak.
        </p>
        <Button onClick={() => query.refetch()}>Cari pembanding lagi</Button>
        <Button variant="ghost" onClick={onScan}>
          Scan produk lain
        </Button>
      </section>
    );
  const data = query.data;
  return (
    <section
      ref={panel}
      tabIndex={-1}
      id="pilihan-pengganti"
      className="photo-detail alternatives-panel"
      aria-label="Pilihan produk pembanding"
    >
      <h2>{data.title}</h2>
      <p>{data.action}</p>
      {data.comparison && data.candidates.length > 0 && (
        <p className="muted">
          Semua angka dibandingkan pada {decimal(data.comparison.size)}{" "}
          {data.comparison.unit}, bukan membandingkan dua ukuran sajian yang
          berbeda.
        </p>
      )}
      {data.candidates[0] && (
        <Candidate candidate={data.candidates[0]} historyId={historyId} />
      )}
      {data.candidates.length > 1 && (
        <details className="more-alternatives">
          <summary>Lihat {data.candidates.length - 1} pilihan lain</summary>
          {data.candidates.slice(1).map((p) => (
            <Candidate key={p.id} candidate={p} historyId={historyId} />
          ))}
        </details>
      )}
      {(data.aiSuggestions?.length ?? 0) > 0 && (
        <div className="ai-alternatives-block">
          <p className="ai-alternatives-label">
            <span className="alt-badge alt-badge-ai">
              Saran AI · Cocokkan label di rak
            </span>{" "}
            Alternatif sejenis yang umum tersedia di minimarket Indonesia:
          </p>
          {data.aiSuggestions!.map((s, idx) => (
            <article
              key={`${s.brand}-${s.name}-${idx}`}
              className="alternative-row alternative-row-ai"
            >
              <h3>{s.name}</h3>
              <p className="muted">
                {s.brand || "Produk pasar Indonesia"} · estimasi{" "}
                <strong>{s.estimatedSugarRange}</strong>
              </p>
              <p>{s.whyBetter}</p>
              <p className="muted">
                <strong>Cek di kemasan:</strong> {s.whatToCheck}
              </p>
            </article>
          ))}
        </div>
      )}
      <Button variant="secondary" onClick={onScan}>
        Scan label pembanding di rak
      </Button>
      <details className="shopping-lessons">
        <summary>Bekal memilih saat belanja</summary>
        {data.lessons.map((l) => (
          <div key={l.title}>
            <h3>{l.title}</h3>
            <p>{l.text}</p>
          </div>
        ))}
        <a
          href="https://www.who.int/news-room/fact-sheets/detail/healthy-diet"
          target="_blank"
          rel="noreferrer"
        >
          Prinsip pola makan WHO
        </a>
      </details>
      <details>
        <summary>Cakupan pencarian & keterbatasan</summary>
        {data.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
        <p>
          Urutan mempertimbangkan gula lebih rendah dan pertukaran zat gizi yang
          diketahui; bukan skor kesehatan atau jaminan termurah. Harga perkiraan
          tidak dipakai sebagai bukti harga pasar.
        </p>
        <Button variant="ghost" onClick={() => query.refetch()}>
          Perbarui pembanding
        </Button>
      </details>
    </section>
  );
}
