import { categorySchema } from "@/core/db/collections";
import { nutrientLabels } from "./label-form";

export type EditorSection = "identity" | "nutrition";

/** Batas atas tiap nutrien. Natrium pake mg jadi angkanya jauh lebih gede. */
function nutrientMax(key: (typeof nutrientLabels)[number][0]) {
  if (key === "sodiumMg") return 100000;
  if (key === "caloriesKcal") return 10000;
  return 1000;
}

/**
 * Isian form "Label lengkap", dibagi 2 bagian lipat: identitas+komposisi dan gizi+harga.
 * Cuma satu bagian yang kebuka biar layar HP ga kepanjangan.
 */
export function LabelFields({
  hidden,
  disabled,
  section,
  onSection,
}: {
  hidden: boolean;
  disabled: boolean;
  section: EditorSection;
  onSection: (section: EditorSection) => void;
}) {
  return (
    <fieldset className="form-grid" hidden={hidden} disabled={disabled}>
      <legend className="sr-only">Informasi label untuk diperiksa</legend>
      <details
        className="label-form-section full"
        data-editor="identity"
        open={section === "identity"}
        onToggle={(e) => {
          if (e.currentTarget.open) onSection("identity");
        }}
      >
        <summary>01 · Identitas & komposisi</summary>
        <div className="form-grid">
          <label className="field full">
            Nama produk
            <input name="name" required maxLength={250} />
          </label>
          <label className="field">
            Merek
            <input name="brand" maxLength={150} />
          </label>
          <label className="field">
            Kategori
            <select name="category">
              {categorySchema.options.map((c) => (
                <option key={c} value={c}>
                  {c.replaceAll("_", " ").toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="field full">
            Komposisi sesuai urutan, pisahkan dengan koma
            <textarea name="ingredients" rows={3} required maxLength={15000} />
          </label>
        </div>
      </details>
      <details
        className="label-form-section full"
        data-editor="nutrition"
        open={section === "nutrition"}
        onToggle={(e) => {
          if (e.currentTarget.open) onSection("nutrition");
        }}
      >
        <summary>02 · Gizi per sajian & harga</summary>
        <div className="form-grid nutrition-fields">
          <label className="field">
            Harga per sajian (Rp)
            <input type="number" name="price" min={1} max={10000000} />
          </label>
          <label className="field">
            Ukuran sajian (g/ml)
            <input
              type="number"
              name="serving"
              min={0.1}
              max={10000}
              step="any"
              required
            />
          </label>
          {nutrientLabels.map(([key, label]) => (
            <label key={key} className="field">
              {label}, per sajian
              <input
                type="number"
                name={key}
                min={0}
                max={nutrientMax(key)}
                step="any"
                required
              />
            </label>
          ))}
          <details className="full optional-label-fields">
            <summary>Tambahkan rasa atau klaim kemasan</summary>
            <label className="field full">
              Rasa atau fungsi, pisahkan dengan koma
              <input name="tags" maxLength={500} />
            </label>
            <label className="field full">
              Klaim kemasan (opsional), pisahkan dengan titik koma
              <input name="claims" maxLength={1000} />
            </label>
          </details>
        </div>
      </details>
    </fieldset>
  );
}
