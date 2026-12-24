import type { PhotoReview } from "./ai/vision-contract";
import { dictionaryData } from "./db/dictionary-data";
import { parseIngredients } from "./ai/local-parser";
import { calculateDeceptionAndSplittingMetrics } from "./algorithms/sugar-splitting";
import { classifyNovaGroup } from "./algorithms/nova-classifier";

const dictionary = dictionaryData();
function normalizeAlias(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s*\[.*\]/g, "")
    .replace(/\d+(?:[.,]\d+)?\s*%/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Kemasan pangan Indonesia sering mencetak komposisi dua bahasa berurutan
 * ("Komposisi : Air, Gula, ... Ingredients : Water, Sugar, ...").
 * Ambil satu bahasa utama saja agar "Gula" dan "Sugar" tidak terhitung sebagai
 * dua sumber gula berbeda (false-positive sugar splitting).
 */
export function cleanPrimaryIngredientsText(raw: string): string {
  const normalized = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  const idMatch = /(?:^|[\s.;])(?:komposisi|bahan(?:-bahan)?)\s*:/i.exec(
    normalized,
  );
  const enMatch = /(?:^|[\s.;])ingredients\s*:/i.exec(normalized);
  let primary = normalized;
  if (idMatch && enMatch) {
    if (idMatch.index < enMatch.index) {
      primary = normalized.slice(
        idMatch.index + idMatch[0].length,
        enMatch.index,
      );
    } else {
      primary = normalized.slice(idMatch.index + idMatch[0].length);
    }
  } else if (idMatch) {
    primary = normalized.slice(idMatch.index + idMatch[0].length);
  } else if (enMatch) {
    primary = normalized.slice(enMatch.index + enMatch[0].length);
  }
  return primary
    .replace(/^[:;\-–—\s]+/, "")
    .replace(/\.\s*$/, "")
    .trim();
}

const aliasLookup = new Map(
  dictionary.flatMap((c) =>
    [c.canonicalName, c.insOrECode, ...c.aliases]
      .map((a) => normalizeAlias(a))
      .filter(Boolean)
      .map((a) => [a, c] as const),
  ),
);

export type CompositionFlag = {
  label: string;
  detail: string;
  tone: "sugar" | "additive" | "allergen";
};

/** Hitung sugar splitting + NOVA dari teks komposisi hasil foto. Rumusnya sama persis kayak analisis label lengkap. */
export function photoCompositionMetrics(ingredientsText: string) {
  const cleaned = cleanPrimaryIngredientsText(ingredientsText);
  if (!cleaned) return null;
  let parsed;
  try {
    parsed = parseIngredients(cleaned);
  } catch {
    parsed = cleaned
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((rawName, orderIndex) => ({
        orderIndex,
        rawName,
        explicitPercentage: null,
        canonicalChemicalName: normalizeAlias(rawName),
        functionalCategory: "UNKNOWN" as const,
      }));
  }
  if (!parsed.length) return null;
  const orderedIngredients = parsed.map((item, idx) => {
    const normalized = normalizeAlias(
      item.canonicalChemicalName || item.rawName,
    );
    const direct = aliasLookup.get(normalized);
    const partial =
      direct ??
      dictionary.find((entry) =>
        entry.aliases.some((alias) => {
          const clean = normalizeAlias(alias);
          return (
            clean.length >= 3 &&
            new RegExp(
              `(?<![\\p{L}\\p{N}])${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
              "u",
            ).test(normalized)
          );
        }),
      );
    return {
      ...item,
      orderIndex: idx,
      canonicalChemicalName: partial?.canonicalName ?? normalized,
      functionalCategory: partial?.functionalCategory ?? ("UNKNOWN" as const),
    };
  });
  return {
    cleanedText: cleaned,
    orderedIngredients,
    novaGroup: classifyNovaGroup(orderedIngredients),
    splitting: calculateDeceptionAndSplittingMetrics(orderedIngredients),
  };
}

/** Deteksi penanda formulasi ultra-proses, krimer, pemanis, dan catatan alergen yang tertulis langsung pada komposisi. */
function detectCompositionFlags(
  cleanedText: string,
  ordered: { rawName: string; canonicalChemicalName: string; functionalCategory: string; explicitPercentage: number | null }[],
  sweeteners: string[],
): { sugarPositionNote: string | null; flags: CompositionFlag[] } {
  const flags: CompositionFlag[] = [];
  const lower = cleanedText.toLowerCase();

  // Analisis posisi gula utama terhadap bahan lain yang mencantumkan persentase eksplisit
  const sugarItems = ordered
    .map((item, idx) => ({ item, rank: idx + 1 }))
    .filter(({ item }) => item.functionalCategory === "HIDDEN_SUGAR");
  let sugarPositionNote: string | null = null;
  if (sugarItems.length === 1) {
    const firstSugar = sugarItems[0];
    const firstItem = ordered[0];
    const laterWithPct = ordered
      .slice(firstSugar.rank)
      .find(
        (item) =>
          item.explicitPercentage !== null ||
          /\d+(?:[.,]\d+)?\s*%/.test(item.rawName),
      );
    // Jika parseIngredients memisahkan "(1.168 %)" jadi sub-item atau menghilangkannya, cek langsung di teks komposisi utama.
    const rawPctMatch =
      !laterWithPct
        ? cleanedText
            .slice(cleanedText.toLowerCase().indexOf(firstSugar.item.rawName.toLowerCase()) + firstSugar.item.rawName.length)
            .match(/,\s*([^,;()]{2,40}?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*%\s*\)/)
        : null;
    const formatIngredientLabel = (raw: string, pct: number | null) => {
      const bracketPct = raw.match(
        /^(\d+(?:[.,]\d+)?\s*%)\s*\[([^\]]+)\]$/,
      );
      if (bracketPct) {
        return `${bracketPct[2].trim()} (${bracketPct[1].replace(/\s+/g, "")})`;
      }
      if (pct !== null && !/%/.test(raw)) return `${raw} (${pct}%)`;
      return raw;
    };
    const namedPct = laterWithPct
      ? formatIngredientLabel(laterWithPct.rawName, laterWithPct.explicitPercentage)
      : rawPctMatch
        ? `${rawPctMatch[1].trim()} (${rawPctMatch[2]}%)`
        : null;
    if (firstSugar.rank === 1) {
      sugarPositionNote = `${firstSugar.item.rawName} ada di urutan #1 — bahan dengan bobot paling banyak pada kemasan ini.`;
    } else if (firstSugar.rank === 2 && /^(air|water)$/i.test(firstItem.rawName.trim())) {
      sugarPositionNote = namedPct
        ? `Gula tidak dipecah, tapi langsung di urutan #2 tepat setelah ${firstItem.rawName} — bahan padat terbanyak (lebih banyak dari ${namedPct}).`
        : `Gula tidak dipecah, tapi langsung di urutan #2 tepat setelah ${firstItem.rawName} — bahan padat paling dominan di produk ini.`;
    } else if (firstSugar.rank <= 3) {
      sugarPositionNote = `Sumber gula (${firstSugar.item.rawName}) muncul di urutan #${firstSugar.rank} dari ${ordered.length} bahan, jadi termasuk komponen utama.`;
    } else {
      sugarPositionNote = `Sumber gula (${firstSugar.item.rawName}) tercatat di urutan #${firstSugar.rank} dari ${ordered.length} bahan.`;
    }
  } else if (sugarItems.length >= 2) {
    const ranks = sugarItems
      .map((s) => `#${s.rank} ${s.item.rawName}`)
      .join(", ");
    sugarPositionNote = `Ditemukan ${sugarItems.length} sumber gula terpisah di daftar bahan: ${ranks}.`;
  }

  if (/\bkrimer\s*(?:minuman|nabati)?\b|non[- ]?dairy\s+creamer/i.test(lower)) {
    flags.push({
      label: "Krimer minuman/nabati",
      detail:
        "Umumnya berbasis sirup glukosa & lemak nabati — penanda formulasi ultra-proses (NOVA 4).",
      tone: "additive",
    });
  }
  if (/perisa\s*(?:sintetik|artifisial|buatan)|synthetic\s+flavou?r/i.test(lower)) {
    flags.push({
      label: "Perisa sintetik",
      detail:
        "Penambah aroma/rasa buatan, salah satu penanda pangan ultra-proses (NOVA 4).",
      tone: "additive",
    });
  }
  if (
    /penstabil|pengemulsi|pengawet|pewarna\s*(?:sintetik|karamel|buatan)|stabilizer|emulsifier|karamel\s+kelas/i.test(
      lower,
    )
  ) {
    flags.push({
      label: "Bahan tambahan (BTP)",
      detail:
        "Terdapat penstabil, pengemulsi, atau pewarna untuk menjaga tekstur & warna kemasan.",
      tone: "additive",
    });
  }
  if (sweeteners.length > 0) {
    flags.push({
      label: `Pemanis: ${sweeteners.join(", ")}`,
      detail:
        "Memberi rasa manis tanpa menambah gram gula pada tabel gizi; tetap perlu diperhatikan jenisnya.",
      tone: "sugar",
    });
  }
  const allergenNote = lower.match(/mengandung\s+([a-z\s,]+?)(?:\)|$|;|,)/i);
  if (
    allergenNote ||
    /\bsusu\b|\bmilk\b|\bkedelai\b|\bsoy\b|\bgluten\b|\bgandum\b|\bkacang\b|\btelur\b/.test(
      lower,
    )
  ) {
    const found: string[] = [];
    if (/\bsusu\b|\bmilk\b|\blaktosa\b|\bwhey\b/.test(lower)) found.push("susu");
    if (/\bkedelai\b|\bsoy\b|\blesitin\s+kedelai\b/.test(lower)) found.push("kedelai");
    if (/\bgandum\b|\bgluten\b|\bterigu\b/.test(lower)) found.push("gandum/gluten");
    if (/\bkacang\b|\bpeanut\b|\balmond\b|\bhazelnut\b/.test(lower)) found.push("kacang");
    if (/\btelur\b|\begg\b/.test(lower)) found.push("telur");
    if (found.length) {
      flags.push({
        label: `Mengandung: ${found.join(", ")}`,
        detail: "Cek kembali bila Anda atau keluarga memiliki alergi/intoleransi.",
        tone: "allergen",
      });
    }
  }

  return { sugarPositionNote, flags };
}

/**
 * Cari nama-nama bahan yang dikenal kamus di teks komposisi.
 * Yang dipilih kecocokan terpanjang, biar "gula" di dalem "gula aren" ga kehitung dua kali.
 * Ingat: ketemu namanya doang = bahannya ADA, bukan berarti tau berapa gramnya.
 */
export function photoIngredientInsights(review: PhotoReview) {
  const cleanedText = cleanPrimaryIngredientsText(review.ingredientsText);
  const text = cleanedText.normalize("NFKC").toLowerCase();
  const matches = dictionary
    .flatMap((entry) =>
      entry.aliases.flatMap((alias) => {
        const escaped = alias
          .toLowerCase()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (!escaped) return [];
        const regex = new RegExp(
          `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
          "gu",
        );
        return [...text.matchAll(regex)].map((m) => ({
          start: m.index!,
          end: m.index! + m[0].length,
          name: entry.canonicalName,
          category: entry.functionalCategory,
          source: entry.sourceUrl,
        }));
      }),
    )
    .sort((a, b) => b.end - b.start - (a.end - a.start));
  const accepted: typeof matches = [];
  for (const match of matches) {
    if (!accepted.some((a) => match.start < a.end && match.end > a.start))
      accepted.push(match);
  }
  accepted.sort((a, b) => a.start - b.start);
  const unique = [...new Map(accepted.map((m) => [m.name, m])).values()];
  const sugarSources = unique
    .filter((m) => m.category === "HIDDEN_SUGAR" || m.name === "laktosa")
    .map((m) => (m.name === "laktosa" ? "laktosa (gula susu)" : m.name));
  const sweeteners = unique
    .filter((m) => m.category === "ARTIFICIAL_SWEETENER")
    .map((m) => m.name);
  const summary = !text.trim()
    ? "Foto belum memuat komposisi. Asal gula, pemanis, dan bahan tambahan belum dapat diperiksa. Tambahkan foto daftar bahan; angka gizi yang sudah terbaca tetap berlaku."
    : sugarSources.length
      ? `Sumber gula yang dikenali: ${sugarSources.join(", ")}. ${sugarSources.length > 1 ? "Nama berbeda ini tetap menyumbang ke gula total yang sama, bukan gula ekstra di luar tabel." : "Bahan ini menyumbang ke gula total pada tabel."} Gram tiap bahan tidak tercantum, jadi tidak ditebak dari urutannya.`
      : "Belum ada nama sumber gula yang cocok dengan kamus dari komposisi terbaca. Ini bukan bukti bebas gula; bahan campuran dan nama yang belum dikenal bisa terlewat.";
  const milkSugarNote = unique.some((m) => m.name === "laktosa")
    ? "Laktosa adalah gula susu. Namanya saja tidak memastikan apakah gula itu berasal dari susu dalam produk atau ditambahkan sebagai bahan tersendiri."
    : null;
  const compositionMetrics = photoCompositionMetrics(review.ingredientsText);
  const { sugarPositionNote, flags } = compositionMetrics
    ? detectCompositionFlags(
        compositionMetrics.cleanedText,
        compositionMetrics.orderedIngredients,
        sweeteners,
      )
    : { sugarPositionNote: null, flags: [] };
  return {
    cleanedText,
    sugarSources,
    milkSugarNote,
    sweeteners,
    recognized: unique,
    compositionMetrics,
    sugarPositionNote,
    flags,
    summary: milkSugarNote ? `${summary} ${milkSugarNote}` : summary,
    accounting:
      "Gula total mencakup gula alami dan tambahan. Jangan menambahkan perkiraan gula dari komposisi ke angka tabel. Tanpa kadar bahan, jumlah tiap sumber dan gula tambahan/bebas tidak dapat dihitung pasti.",
  };
}
