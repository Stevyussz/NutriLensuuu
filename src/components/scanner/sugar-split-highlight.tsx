import { useId } from "react";
import type { z } from "zod";
import type { splittingSchema } from "@/core/analysis-schema";
import { decimal } from "@/core/utils";

// Dipake di dua tempat: hasil foto dan hasil analisis (contoh/label manual).
// Cukup butuh field yang ini aja, jadi dua-duanya bisa ngoper datanya langsung.
type Splitting = Pick<
  z.infer<typeof splittingSchema>,
  | "weightedIngredients"
  | "consolidatedRank"
  | "sugarCount"
  | "isSugarSplittingDetected"
  | "totalEstimatedSugarWeight"
  | "firstIngredientWeight"
>;

/**
 * Temuan utama BongkarLabel, ditaruh paling atas di hasil.
 * Produsen kadang mecah gula jadi beberapa nama (gula, sirup glukosa, maltodekstrin, dll)
 * biar masing-masing keliatan kecil dan ga nongol di urutan pertama komposisi.
 * Di sini semua sumber gula digabung, terus kita liat gabungannya naik ke urutan berapa.
 * Kalau sumber gulanya cuma satu atau ga ada, komponen ini ga muncul sama sekali.
 */
export function SugarSplitHighlight({
  splitting,
  onOpen,
  compact = false,
}: {
  splitting: Splitting | null | undefined;
  onOpen: () => void;
  /** Versi satu paragraf buat ditaruh di dalem kartu ringkasan, biar halaman di HP ga kepanjangan. */
  compact?: boolean;
}) {
  const titleId = useId();
  if (!splitting || splitting.sugarCount < 2) return null;
  const names = splitting.weightedIngredients
    .filter((item) => item.functionalCategory === "HIDDEN_SUGAR")
    .map((item) => item.rawName);
  const firstSugarRank =
    splitting.weightedIngredients.findIndex(
      (item) => item.functionalCategory === "HIDDEN_SUGAR",
    ) + 1;
  const mergedRank =
    splitting.consolidatedRank.find((item) => item.isSugar)?.rank ?? null;
  const detected = splitting.isSugarSplittingDetected;
  if (compact) {
    if (!detected) return null;
    return (
      <p className="sugar-split-inline">
        <strong>Gula dipecah jadi {names.length} nama</strong> (
        {names.join(", ")}).
        {mergedRank !== null && mergedRank < firstSugarRank && (
          <>
            {" "}
            Kalau digabung, gula naik dari urutan #{firstSugarRank} ke{" "}
            <strong>urutan #{mergedRank}</strong>.
          </>
        )}{" "}
        <button type="button" className="text-link" onClick={onOpen}>
          Lihat urutannya
        </button>
      </p>
    );
  }
  return (
    <section
      className={`sugar-split-highlight${detected ? " is-detected" : ""}`}
      aria-labelledby={titleId}
    >
      <p className="sugar-split-kicker">
        {detected ? "Temuan utama" : "Sumber gula"}
      </p>
      <h2 id={titleId}>
        {detected
          ? `Gula dipecah jadi ${names.length} nama`
          : `Ada ${names.length} nama sumber gula`}
      </h2>
      <ul className="sugar-split-names">
        {names.map((name, index) => (
          <li key={`${name}-${index}`}>{name}</li>
        ))}
      </ul>
      {mergedRank !== null && (
        <p className="sugar-split-rank">
          {mergedRank < firstSugarRank ? (
            <>
              Sendiri-sendiri, sumber gula pertama ada di urutan #
              {firstSugarRank}. Kalau digabung, gula naik ke{" "}
              <strong>urutan #{mergedRank}</strong>
            </>
          ) : (
            <>
              Kalau semua sumber gula digabung, posisinya ada di{" "}
              <strong>urutan #{mergedRank}</strong>
            </>
          )}
          {detected &&
            ` (perkiraan ${decimal(splitting.totalEstimatedSugarWeight)}% vs bahan pertama ${decimal(splitting.firstIngredientWeight)}%)`}
          .
        </p>
      )}
      <p className="sugar-split-note">
        Perkiraan dari urutan komposisi, bukan berat terukur.{" "}
        <button type="button" className="text-link" onClick={onOpen}>
          Lihat urutan lengkapnya
        </button>
      </p>
    </section>
  );
}
