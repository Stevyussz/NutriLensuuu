// Helper buat form "Label lengkap" di halaman scanner.
// Form-nya sengaja uncontrolled (nilainya dipegang DOM, bukan state React),
// jadi kalau mau ngisi dari hasil foto/katalog kita set langsung ke elemen input-nya.

/** Daftar nutrien yang ada di form + label yang ditampilin ke user. */
export const nutrientLabels = [
  ["caloriesKcal", "Energi (kkal)"],
  ["sugarGrams", "Gula (g)"],
  ["proteinGrams", "Protein (g)"],
  ["sodiumMg", "Natrium (mg)"],
  ["saturatedFatGrams", "Lemak jenuh (g)"],
  ["fiberGrams", "Serat (g)"],
] as const;

type NutrientKey = (typeof nutrientLabels)[number][0];

/** Bentuk minimal data yang bisa dipake buat ngisi form (hasil foto, katalog, atau riwayat). */
export type LabelDraft = {
  name: string;
  brand: string;
  category: string;
  servingSizeGrams: number | null;
  ingredientsText: string;
  nutrition: Record<NutrientKey, number | null>;
};

/**
 * Isi form label dari draft. `extra` buat field tambahan kayak harga/rasa/klaim
 * yang mau dikosongin. Nilai null jadi string kosong, bukan "null" atau 0,
 * soalnya angka yang ga kebaca ga boleh dianggap nol.
 */
export function fillLabelForm(
  form: HTMLFormElement,
  draft: LabelDraft,
  extra: Record<string, string> = {},
) {
  const values: Record<string, string | number | null> = {
    name: draft.name,
    brand: draft.brand,
    category: draft.category,
    serving: draft.servingSizeGrams ?? "",
    ingredients: draft.ingredientsText,
    ...extra,
    ...draft.nutrition,
  };
  for (const [name, value] of Object.entries(values)) {
    const element = form.elements.namedItem(name);
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    )
      element.value = value === null ? "" : String(value);
  }
}

/** Field opsional yang dikosongin tiap kali form diisi dari sumber baru. */
export const clearedOptionalFields = { price: "", tags: "", claims: "" };

/** Ganti URL ke tab hasil tanpa nambah history browser (tombol Back tetap normal). */
export function showResultInUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("history");
  url.hash = "hasil-ringkas";
  window.history.replaceState(window.history.state, "", url);
}

/** Balikin URL ke halaman scanner polos (buat mulai scan baru). */
export function clearResultUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("history");
  url.hash = "";
  window.history.replaceState(window.history.state, "", url);
}
