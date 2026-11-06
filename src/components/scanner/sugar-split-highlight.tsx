import type { photoCompositionMetrics } from "@/core/photo-ingredients";
import { decimal } from "@/core/utils";

type Metrics = NonNullable<ReturnType<typeof photoCompositionMetrics>>;

/**
 * Temuan utama BongkarLabel, ditaruh paling atas di hasil foto.
 * Produsen kadang mecah gula jadi beberapa nama (gula, sirup glukosa, maltodekstrin, dll)
 * biar masing-masing keliatan kecil dan ga nongol di urutan pertama komposisi.
 * Di sini semua sumber gula digabung, terus kita liat gabungannya naik ke urutan berapa.
 * Kalau sumber gulanya cuma satu atau ga ada, komponen ini ga muncul sama sekali.
 */
export function SugarSplitHighlight({
  metrics,
  onOpen,
}: {
  metrics: Metrics | null;
  onOpen: () => void;
}) {
  if (!metrics || metrics.splitting.sugarCount < 2) return null;
  const { splitting } = metrics;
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
  return (
    <section
      className={`sugar-split-highlight${detected ? " is-detected" : ""}`}
      aria-labelledby="sugar-split-title"
    >
      <p className="sugar-split-kicker">
        {detected ? "Temuan utama" : "Sumber gula"}
      </p>
      <h2 id="sugar-split-title">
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
