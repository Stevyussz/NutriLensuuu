import Link from "next/link";
import type { RefObject } from "react";
import type { Analysis } from "@/core/analysis-schema";
import type { HealthProfile } from "@/core/db/collections";
import { claimStatusLabels, profileStatusLabels } from "@/core/presentation";
import { decimal, rupiah } from "@/core/utils";
import { QuickVerdict } from "./quick-verdict";
import { XRayIngredientCard } from "./XRayIngredientCard";
import { SugarSplittingChart } from "./SugarSplittingChart";
import { ParetoSwapMatrix } from "./ParetoSwapMatrix";

export type ResultDetail = "overview" | "ingredients" | "sugar" | "swaps";

/**
 * Tampilan hasil analisis lengkap (dari form label, teks, atau contoh).
 * Dibagi 4 tab: Ringkasan, Komposisi, Sumber gula, Pilihan pengganti.
 * Tab-nya pake hash URL (#komposisi dll) biar bisa di-back & di-share.
 * Detail teknis kayak sumber data & keterbatasan sengaja ditaruh di lipatan bawah.
 */
export function AnalysisResult({
  result,
  hidden,
  detail,
  onDetail,
  health,
  restoredAt,
  scanPending,
  headingRef,
  onEntry,
  onExamples,
}: {
  result: Analysis;
  hidden: boolean;
  detail: ResultDetail;
  onDetail: (detail: ResultDetail) => void;
  health: HealthProfile | undefined;
  /** tanggal simpan kalau hasil ini dibuka dari Riwayat */
  restoredAt?: string;
  scanPending: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEntry: () => void;
  onExamples: () => void;
}) {
  return (
    <div
      className="scan-results"
      aria-live="polite"
      aria-busy={scanPending}
      hidden={hidden}
    >
      <section className="result-header">
        <div className="result-heading-row">
          <h1 ref={headingRef} tabIndex={-1}>
            {result.extractedProductData.name}
          </h1>
          <p className={`status status-${result.aiVerdict.medicalStatus}`}>
            {profileStatusLabels[result.aiVerdict.medicalStatus]}
          </p>
        </div>
        {restoredAt && (
          <p className="history-restored">
            Hasil tersimpan · {new Date(restoredAt).toLocaleDateString("id-ID")}{" "}
            · memakai profil saat itu.{" "}
            <Link href="/history">Kembali ke riwayat</Link>
          </p>
        )}
        {detail === "overview" && health && (
          <QuickVerdict
            result={result}
            health={health}
            onSwaps={() => onDetail("swaps")}
            onSugar={() => onDetail("sugar")}
          />
        )}
        <nav className="result-navigation" aria-label="Telusuri hasil analisis">
          <a
            href="#hasil-ringkas"
            aria-current={detail === "overview" ? "page" : undefined}
            onClick={() => onDetail("overview")}
          >
            Ringkasan
          </a>
          <a
            href="#komposisi"
            aria-current={detail === "ingredients" ? "page" : undefined}
            onClick={() => onDetail("ingredients")}
          >
            Komposisi
          </a>
          <a
            href="#sumber-gula"
            aria-current={detail === "sugar" ? "page" : undefined}
            onClick={() => onDetail("sugar")}
          >
            Sumber gula
          </a>
          <a
            href="#pilihan-pengganti"
            aria-current={detail === "swaps" ? "page" : undefined}
            onClick={() => onDetail("swaps")}
          >
            Pilihan pengganti
          </a>
        </nav>
        <div className="result-actions">
          <a
            className="button button-secondary"
            href="#label-entry"
            onClick={onEntry}
          >
            Periksa label lain
          </a>
          <a
            className="button button-ghost"
            href="#contoh-analisis"
            onClick={onExamples}
          >
            Contoh lainnya
          </a>
        </div>
        <details className="result-more" hidden={detail !== "overview"}>
          <summary>Gizi lengkap, sumber & penjelasan</summary>
          <details className="result-verdict" hidden={detail !== "overview"}>
            <summary>Penjelasan lebih rinci</summary>
            <p>{result.aiVerdict.explanation}</p>
          </details>
          <details className="result-provenance">
            <summary>Asal label dan batas pembacaan</summary>
            <p className="muted text-sm">
              {result.extractedProductData.source.note}
            </p>
            {result.extractedProductData.source.url && (
              <a
                href={result.extractedProductData.source.url}
                target="_blank"
                rel="noreferrer"
                className="text-link text-sm"
              >
                Sumber label produk
              </a>
            )}
          </details>
          <details className="nutrition-detail" hidden={detail !== "overview"}>
            <summary>Angka gizi & harga lainnya</summary>
            <dl className="metric-strip">
              {(
                [
                  ["caloriesKcal", "Energi / sajian", "kkal"],
                  ["saturatedFatGrams", "Lemak jenuh / sajian", "g"],
                  ["fiberGrams", "Serat / sajian", "g"],
                ] as const
              ).map(([key, label, unit]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {decimal(result.extractedProductData.nutrition[key])}{" "}
                    <span className="text-base">{unit}</span>
                  </dd>
                </div>
              ))}

              <div>
                <dt>Gula / sajian</dt>
                <dd>
                  {decimal(result.extractedProductData.nutrition.sugarGrams)}{" "}
                  <span className="text-base">g</span>
                </dd>
              </div>
              <div>
                <dt>Natrium / sajian</dt>
                <dd>
                  {decimal(result.extractedProductData.nutrition.sodiumMg)}{" "}
                  <span className="text-base">mg</span>
                </dd>
              </div>
              <div>
                <dt>Protein / sajian</dt>
                <dd>
                  {decimal(result.extractedProductData.nutrition.proteinGrams)}{" "}
                  <span className="text-base">g</span>
                </dd>
              </div>
              <div>
                <dt>
                  Harga / sajian{" "}
                  {result.extractedProductData.priceIdr !== null &&
                  result.extractedProductData.priceSource === "ESTIMATE"
                    ? "(estimasi)"
                    : ""}
                </dt>
                <dd className="!text-2xl">
                  {rupiah(result.extractedProductData.priceIdr)}
                </dd>
              </div>
            </dl>
          </details>
          <details className="notice" hidden={detail !== "overview"}>
            <summary>Sumber analisis & keterbatasan</summary>
            <p>{result.notice}</p>
            <details className="mt-2">
              <summary>Rincian analisis</summary>
              <p className="muted text-sm mb-0">
                {result.cacheHit ? "Cache sesuai profil" : "Analisis baru"} ·{" "}
                {decimal(result.executionTimeMs)} ms · NOVA{" "}
                {result.extractedProductData.novaGroup} (heuristik) · Klaim:{" "}
                {claimStatusLabels[result.aiVerdict.claimStatus]}
              </p>
            </details>
          </details>
        </details>
      </section>
      <div className="result-detail" hidden={detail !== "ingredients"}>
        <XRayIngredientCard analysis={result} />
      </div>
      <div className="result-detail" hidden={detail !== "sugar"}>
        <SugarSplittingChart analysis={result} />
      </div>
      <details
        className="panel population-detail"
        hidden={detail !== "overview"}
      >
        <summary>Konteks populasi pembanding</summary>
        <p>
          Persentil gula:{" "}
          {result.percentiles.sugarPercentileRank ?? "belum tersedia"} ·
          Persentil natrium:{" "}
          {result.percentiles.sodiumPercentileRank ?? "belum tersedia"} ·
          Populasi: {result.percentiles.population} label.
        </p>
        <p className="muted text-sm">{result.percentiles.basis}</p>
        <p className="muted text-sm mb-0">
          Biaya per gram protein:{" "}
          {result.nutritionScore.costPerGramProteinIdr === null
            ? "Tidak dihitung, harga belum diisi atau protein nol"
            : rupiah(result.nutritionScore.costPerGramProteinIdr)}
          . Proksi GL gula:{" "}
          {result.nutritionScore.sugarOnlyGlycemicLoadProxy === null
            ? "Tidak dihitung, GI spesifik belum terverifikasi"
            : decimal(result.nutritionScore.sugarOnlyGlycemicLoadProxy)}
          .
        </p>
      </details>
      <div className="result-detail" hidden={detail !== "swaps"}>
        <ParetoSwapMatrix analysis={result} />
      </div>
    </div>
  );
}
