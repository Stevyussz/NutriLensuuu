import type { PhotoReview } from "@/core/ai/vision-contract";
import { decimal } from "@/core/utils";
import { PhotoInspector } from "./photo-inspector";
import { nutrientLabels } from "./label-form";

/** Nama pembaca yang dipake buat hasil foto, biar user tau angkanya dari mana. */
function readerName(engine: PhotoReview["engine"]) {
  if (engine === "LOCAL_OCR") return "OCR lokal";
  if (engine === "GEMINI_CROSSCHECKED" || engine === "ROUTER_CROSSCHECKED")
    return `${engine.startsWith("ROUTER") ? "Vision 9Router" : "Gemini"} dengan pemeriksaan OCR lokal`;
  return engine === "ROUTER_VISION" ? "Vision 9Router" : "Gemini";
}

/**
 * Panel "Cocokkan dengan foto Anda": muncul habis foto kebaca, sebelum analisis lengkap.
 * Isinya angka penting, foto yang bisa di-zoom, bagian yang perlu dicek, dan teks mentah.
 * Tujuannya biar user ngecek dulu, AI bisa salah baca.
 */
export function OcrReviewPanel({
  review,
  photoPreviews,
}: {
  review: PhotoReview;
  photoPreviews: string[];
}) {
  return (
    <section className="ocr-review" aria-label="Tinjau hasil pembacaan foto">
      <h3>Cocokkan dengan foto Anda</h3>
      <div className="draft-brief">
        <strong>Terbaca dari foto, belum dikonfirmasi</strong>
        <p>
          Gula{" "}
          {review.nutrition.sugarGrams === null
            ? "belum terbaca"
            : `${decimal(review.nutrition.sugarGrams)} g`}{" "}
          · Natrium{" "}
          {review.nutrition.sodiumMg === null
            ? "belum terbaca"
            : `${decimal(review.nutrition.sodiumMg)} mg`}{" "}
          / sajian.
        </p>
      </div>
      <p className="muted text-sm">
        Pembaca: {readerName(review.engine)}. {review.providerNotice}
      </p>
      <p>
        Periksa nama, kolom gizi, ukuran sajian dan urutan komposisi. Isi bagian
        gizi yang kosong sebelum menganalisis. Harga bersifat opsional.
      </p>
      <div className="photo-previews">
        {photoPreviews.map((url, index) => (
          <PhotoInspector
            key={url}
            url={url}
            index={index}
            alt={`Foto label ${index + 1} yang diunggah`}
          />
        ))}
      </div>
      {review.issues.length > 0 && (
        <details open>
          <summary>
            Bagian yang perlu diperiksa ({review.issues.length})
          </summary>
          <ul>
            {review.issues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>Teks terbaca dan konversi satuan</summary>
        <p>
          Judul kolom: {review.evidence.basisText ?? "Belum terbaca"}. Sajian:{" "}
          {review.evidence.servingText ?? "Belum terbaca"}.
        </p>
        <dl>
          {nutrientLabels.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{review.evidence.nutritionText[key] ?? "Belum terbaca"}</dd>
            </div>
          ))}
        </dl>
        {review.conversions.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </details>
      {review.rawText && (
        <details>
          <summary>Teks OCR lokal untuk dicocokkan</summary>
          <pre className="ocr-raw-text">{review.rawText}</pre>
        </details>
      )}
    </section>
  );
}
