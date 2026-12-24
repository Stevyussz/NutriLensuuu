import type { Db, ObjectId } from "mongodb";
import { Type, type Schema } from "@google/genai";
import { catalogueSchema, type CatalogueProduct } from "./db/catalogue";
import type { HealthProfile } from "./db/collections";
import { photoReviewSchema, type PhotoReview } from "./ai/vision-contract";
import { aiAvailable, generateStructuredJson } from "./ai/provider";
import { photoDecision, photoDisplayName } from "./photo-decision";
import {
  aiAlternativeSuggestionSchema,
  photoAlternativesSchema,
  type AiAlternativeSuggestion,
  type PhotoAlternative,
  type PhotoAlternatives,
} from "./photo-alternatives-schema";
import { allergyConflict } from "./food-allergy-match";
import { reconcilePhotoReading } from "./ai/vision-policy";
import { candidateMatch } from "./product-research";
import { decimal } from "./utils";
import { enforceRequestLimit } from "./security/shared-rate-limiter";
import { cacheVerifiedLiveCatalogue } from "./db/community-learning";
const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const families = [
  ["coffee", /kopi|coffee|latte|cappuccino|espresso|macchiato/i, "coffees"],
  ["tea", /\bteh\b|\btea\b/i, "iced-teas"],
  ["yogurt", /yog[hu]*urt/i, "yogurts"],
  ["milk", /\bsusu\b|\bmilk\b/i, "milks"],
  ["juice", /\bjus\b|juice|nectar/i, "fruit-juices"],
  ["soda", /soda|cola|carbonat|bersoda/i, "sodas"],
  ["cereal", /oat|sereal|cereal|corn.?flake/i, "breakfast-cereals"],
  ["noodles", /\bmi\b|\bmie\b|noodle|indomie|sedaap/i, "instant-noodles"],
  ["biscuits", /biskuit|biscuit|cracker|wafer/i, "biscuits"],
  ["bread", /\broti\b|bread/i, "breads"],
] as const;
/**
 * Tentuin "keluarga" produk dari namanya (kopi, teh, susu, dll) biar pembandingnya apel-ke-apel.
 * Produk yang ga pantes dibandingin (alkohol, susu formula bayi) atau satuannya ga nyambung
 * (misal es krim tapi pake ml, kopi bubuk tapi pake ml) langsung null.
 */
export function productFamily(name: string, unit: "g" | "ml") {
  if (
    /\b(?:beer|bir|wine|vodka|whiske?y|alkohol|alcohol|infant|formula|bayi)\b/i.test(
      name,
    )
  )
    return null;
  if (
    unit === "ml" &&
    /ice.?cream|es.?krim|monaka|waffle|biscuit|biskuit|wafer|permen|candy/i.test(
      name,
    )
  )
    return null;
  if (
    unit === "ml" &&
    /bubuk|powder|sachet|saset|konsentrat|concentrat|seduh|3\s*(?:in|dalam)\s*1/i.test(
      name,
    )
  )
    return null;
  const f = families.find(([, re]) => re.test(name));
  if (f && ["coffee", "tea", "milk"].includes(f[0]) && unit === "g") {
    if (!/bubuk|powder|sachet|saset|instan|tea.?bag|celup/i.test(name))
      return null;
    return {
      id: f[0] + "-dry",
      pattern: f[1],
      tag:
        f[0] === "coffee"
          ? "instant-coffees"
          : f[0] === "milk"
            ? "milk-powders"
            : "teas",
    };
  }
  return f ? { id: f[0], pattern: f[1], tag: f[2] } : null;
}
/** Ukuran pembanding = takaran saji x jumlah sajian (satu kemasan), plus satuannya (g/ml). Null kalau ga kebaca. */
export function photoComparison(review: PhotoReview) {
  const unit = review.evidence.servingText
    ?.match(/\d[\d.,]*\s*(ml|gram|g)\b/i)?.[1]
    ?.toLowerCase();
  if (!unit || review.servingSizeGrams === null || review.servingSizeGrams <= 0)
    return null;
  return {
    unit: (unit === "ml" ? "ml" : "g") as "ml" | "g",
    size: review.servingSizeGrams * (review.servingsPerContainer ?? 1),
  };
}
/** Satuan produk katalog: ikutin basis tabel gizinya (per 100 g / per 100 ml), kalau ga ada pake satuan sajian. */
function catalogueUnit(p: CatalogueProduct) {
  return p.nutritionBasis === "PER_100_ML"
    ? "ml"
    : p.nutritionBasis === "PER_100_G"
      ? "g"
      : p.servingUnit;
}
/**
 * Saring & urutin produk pengganti: satuan & keluarga harus sama, gula per ukuran yang sama harus lebih rendah,
 * alergen user dibuang. Sekalian nyiapin "bekal belanja" (tips milih) biar tetap berguna walau kandidatnya kosong.
 */
export function rankAlternatives(
  review: PhotoReview,
  health: HealthProfile,
  rows: CatalogueProduct[],
  now = new Date().toISOString(),
): PhotoAlternatives {
  const comparison = photoComparison(review);
  const d = photoDecision(review, health);
  const family = comparison
    ? productFamily(review.name, comparison.unit)
    : null;
  const lessons = [
    {
      title: "Samakan ukurannya dulu",
      text: comparison
        ? `Bandingkan pada ${decimal(comparison.size)} ${comparison.unit}. Botol kecil dan sajian kecil bisa terlihat lebih rendah gula hanya karena porsinya berbeda.`
        : "Cek takaran saji dan jumlah sajian. Angka per sajian belum tentu sama dengan isi satu kemasan.",
    },
    {
      title: "Lebih rendah gula belum berarti lebih baik dalam semua hal",
      text: "Periksa juga natrium, lemak jenuh, protein, dan bahan yang perlu kamu hindari. Angka yang belum tersedia bukan nol.",
    },
    {
      title: "Baca angka, bukan hanya klaim depan",
      text: "Less sugar membandingkan dengan produk acuan tertentu. Gula, madu, dan sirup dalam komposisi sudah termasuk gula total pada tabel; jangan dijumlahkan lagi.",
    },
  ];
  const base = {
    checkedAt: now,
    comparison,
    candidates: [] as PhotoAlternative[],
    warnings: [] as string[],
    lessons,
  };
  if (
    d.needsVision ||
    review.nutrition.sugarGrams === null ||
    !comparison ||
    !family
  )
    return photoAlternativesSchema.parse({
      ...base,
      status: "NEED_LABEL",
      title: "Dasar pembandingnya belum cukup.",
      action:
        "Tambahkan foto nama produk dan takaran saji. Angka gula serta satuan harus jelas agar produk lain dapat dibandingkan dengan adil.",
    });
  if (allergyConflict(review.ingredientsText, health.allergies))
    return photoAlternativesSchema.parse({
      ...base,
      status: "ALLERGY_ALERT",
      title: "Utamakan bahan pemicu alergimu.",
      action:
        "Ada kecocokan bahan dengan alergi di profil. Hindari jika itu pemicumu, lalu periksa label dan peringatan alergennya; gula rendah tidak menghapus risiko tersebut.",
    });
  const original =
    (review.nutrition.sugarGrams * comparison.size) / review.servingSizeGrams!;
  const originalPer100 =
    (review.nutrition.sugarGrams * 100) / review.servingSizeGrams!;
  const unique = new Map<string, PhotoAlternative>();
  const conflicts = new Set<string>();
  for (const raw of rows) {
    const parsed = catalogueSchema.safeParse(raw);
    if (!parsed.success) continue;
    const p = parsed.data;
    if (new URL(p.sourceUrl).pathname.split("/")[2] !== p.providerCode)
      continue;
    if (conflicts.has(p.providerCode)) continue;
    if (
      !p.countries.some((c) => /^(?:en:)?indonesia$/i.test(c)) ||
      catalogueUnit(p) !== comparison.unit ||
      productFamily(p.name, comparison.unit)?.id !== family.id
    )
      continue;
    if (
      !p.name.trim() ||
      !p.brand.trim() ||
      !/^https:\/\/world\.openfoodfacts\.org\/product\/\d{6,24}(?:\/|$)/.test(
        p.sourceUrl,
      )
    )
      continue;
    if (candidateMatch(review, p.name, p.brand) === "NAME_VARIANT") continue;
    if (
      fold(p.name.replace(/\s+/g, " ")) ===
        fold(review.name.replace(/\s+/g, " ")) &&
      fold(p.brand) === fold(review.brand)
    )
      continue;
    const age = Date.parse(now) - Date.parse(p.retrievedAt);
    if (age < 0 || age > 365 * 86400000) continue;
    if (
      health.allergies.length &&
      (!p.ingredientsText.trim() ||
        allergyConflict(
          p.ingredientsText + " " + p.allergens.join(" "),
          health.allergies,
        ))
    )
      continue;
    const divisor =
      p.nutritionBasis === "PER_SERVING"
        ? p.servingSizeGrams
        : p.nutritionBasis === "UNKNOWN"
          ? null
          : 100;
    if (!divisor || p.nutrition.sugarGrams === null) continue;
    const per100 = (p.nutrition.sugarGrams * 100) / divisor;
    if (per100 < 0 || per100 > 100 || originalPer100 - per100 < 0.1) continue;
    const amount = (key: keyof typeof p.nutrition) =>
      p.nutrition[key] === null
        ? null
        : Math.round(((p.nutrition[key]! * comparison.size) / divisor) * 100) /
          100;
    const sugar = amount("sugarGrams")!;
    if (
      ["proteinGrams", "saturatedFatGrams", "fiberGrams"].some((k) => {
        const v = amount(k as keyof typeof p.nutrition);
        return v !== null && (v * 100) / comparison.size > 100;
      }) ||
      (amount("sodiumMg") !== null &&
        (amount("sodiumMg")! * 100) / comparison.size > 100000)
    )
      continue;
    const previous = unique.get(p.providerCode);
    if (
      previous &&
      Math.abs(previous.sugarGrams - sugar) > comparison.size * 0.001
    ) {
      conflicts.add(p.providerCode);
      unique.delete(p.providerCode);
      continue;
    }

    const tradeoffs: string[] = [];
    for (const [key, label] of [
      ["sodiumMg", "natrium"],
      ["saturatedFatGrams", "lemak jenuh"],
      ["proteinGrams", "protein"],
    ] as const) {
      const v = amount(key),
        ref =
          review.nutrition[key] === null
            ? null
            : (review.nutrition[key]! * comparison.size) /
              review.servingSizeGrams!;
      if (v === null || ref === null)
        tradeoffs.push(
          `${label[0].toUpperCase() + label.slice(1)} belum cukup lengkap untuk dibandingkan.`,
        );
      else if (
        (key === "proteinGrams" && v < ref) ||
        (key !== "proteinGrams" && v > ref)
      )
        tradeoffs.push(
          `${label[0].toUpperCase() + label.slice(1)} ${key === "proteinGrams" ? "lebih rendah" : "lebih tinggi"}: ${decimal(v)} ${key === "sodiumMg" ? "mg" : "g"} dibanding ${decimal(ref)} ${key === "sodiumMg" ? "mg" : "g"} pada ukuran yang sama.`,
        );
    }
    if (!p.ingredientsText.trim())
      tradeoffs.push(
        "Komposisi belum tersedia; pemanis dan alergen perlu diperiksa langsung.",
      );
    else
      tradeoffs.push(
        "Cocokkan lagi komposisi dan peringatan alergen pada kemasan; formula bisa berubah.",
      );
    const packageName = [...p.name.matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|g)\b/gi)];
    const packageFromName =
      packageName.length === 1 &&
      !/\d\s*[x×]\s*\d/i.test(p.name) &&
      !/\b(?:per|sajian|isi|dus|karton|multipack|bundle|x)\b/i.test(p.name)
        ? {
            amount: Number(packageName[0][1].replace(",", ".")),
            unit: packageName[0][2].toLowerCase() as "g" | "ml",
          }
        : null;
    const recordedPack =
      p.packageQuantity && p.packageUnit
        ? { amount: p.packageQuantity, unit: p.packageUnit }
        : null;
    const partialPack = Boolean(p.packageQuantity) !== Boolean(p.packageUnit);
    const conflictingPack =
      recordedPack &&
      packageFromName &&
      (recordedPack.amount !== packageFromName.amount ||
        recordedPack.unit !== packageFromName.unit);
    const pack =
      partialPack || conflictingPack ? null : (recordedPack ?? packageFromName);
    unique.set(p.providerCode, {
      id: p.providerCode,
      barcode: p.providerCode,
      name: p.name,
      brand: p.brand,
      family: family.id,
      unit: comparison.unit,
      comparisonSize: comparison.size,
      sugarGrams: sugar,
      originalSugarGrams: original,
      reductionPercent: Math.min(
        100,
        Math.round(((originalPer100 - per100) / originalPer100) * 1000) / 10,
      ),
      sodiumMg: amount("sodiumMg"),
      saturatedFatGrams: amount("saturatedFatGrams"),
      proteinGrams: amount("proteinGrams"),
      reasons: [
        `${decimal(sugar)} g gula dibanding ${decimal(original)} g pada ${decimal(comparison.size)} ${comparison.unit} yang sama.`,
      ],
      tradeoffs: tradeoffs.slice(0, 6),
      sourceKind: "CATALOGUE",
      sourceUrl: p.sourceUrl,
      sourceDate: p.retrievedAt,
      packageQuantity: pack?.amount ?? null,
      packageUnit: pack?.unit ?? null,
    });
  }
  // Tujuannya gula lebih rendah. Kalau ada yang dikorbanin (misal natrium naik), tetap ditampilin, ga disembunyiin di satu skor.
  const candidates = [...unique.values()]
    .sort(
      (a, b) =>
        a.tradeoffs.filter((t) => /lebih tinggi|lebih rendah/.test(t)).length -
          b.tradeoffs.filter((t) => /lebih tinggi|lebih rendah/.test(t))
            .length ||
        a.sugarGrams - b.sugarGrams ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 3);
  return photoAlternativesSchema.parse({
    ...base,
    candidates,
    warnings: conflicts.size
      ? [
          "Ada versi katalog dengan angka gula berbeda; produk tersebut dikeluarkan dari rekomendasi.",
        ]
      : [],
    status: candidates.length ? "FOUND" : "NO_MATCH",
    title: candidates.length
      ? "Ada pilihan sejenis dengan gula lebih sedikit."
      : "Belum ada pengganti yang cukup terbukti.",
    action: candidates.length
      ? `${candidates[0].brand} ${candidates[0].name} bisa kamu bandingkan untuk mengurangi gula. Lihat juga kekurangannya sebelum membeli.`
      : `Kalau tetap memilih ini, tentukan porsi yang benar-benar diminum atau dimakan. Scan label produk sejenis untuk membandingkan; tidak ada merek yang diada-adakan.`,
  });
}
const failedSources = new Map<string, number>();
const liveCache = new Map<
  string,
  { until: number; rows: CatalogueProduct[] }
>();
const pending = new Map<string, Promise<CatalogueProduct[]>>();
/** Ubah data mentah Open Food Facts jadi format katalog kita. Yang datanya ga lengkap atau udah obsolete dibuang. */
export function liveCatalogueProduct(
  raw: unknown,
  now: string,
): CatalogueProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, any>;
  if (
    typeof p.code !== "string" ||
    typeof p.product_name !== "string" ||
    p.obsolete === 1 ||
    p.obsolete === true
  )
    return null;
  const serving =
    typeof p.serving_size === "string"
      ? p.serving_size.match(/^(\d+(?:[.,]\d+)?)\s*(ml|g)\b/i)
      : null;
  const quantity =
    typeof p.product_quantity === "number" && p.product_quantity > 0
      ? p.product_quantity
      : null;
  const unit = ["g", "ml"].includes(p.product_quantity_unit)
    ? p.product_quantity_unit
    : (serving?.[2].toLowerCase() ?? null);
  if (
    serving &&
    p.product_quantity_unit &&
    p.product_quantity_unit !== serving[2].toLowerCase()
  )
    return null;
  const n = p.nutriments ?? {};
  const servingSize = serving ? Number(serving[1].replace(",", ".")) : null;
  const useServing =
    servingSize !== null && typeof n.sugars_serving === "number";
  const names = {
    caloriesKcal: "energy-kcal",
    sugarGrams: "sugars",
    sodiumMg: "sodium",
    saturatedFatGrams: "saturated-fat",
    proteinGrams: "proteins",
    fiberGrams: "fiber",
  };
  const nutrition = Object.fromEntries(
    Object.entries(names).map(([key, name]) => {
      const v = n[name + (useServing ? "_serving" : "_100g")];
      return [
        key,
        typeof v === "number" && Number.isFinite(v)
          ? v * (key === "sodiumMg" ? 1000 : 1)
          : null,
      ];
    }),
  );
  const date =
    typeof p.last_modified_t === "number"
      ? new Date(p.last_modified_t * 1000)
      : null;
  const parsed = catalogueSchema.safeParse({
    providerCode: p.code,
    name: p.product_name,
    brand: typeof p.brands === "string" ? p.brands : "",
    category: "LAINNYA",
    servingSizeGrams: servingSize,
    servingUnit: unit,
    nutrition,
    nutritionBasis: useServing
      ? "PER_SERVING"
      : unit === "ml"
        ? "PER_100_ML"
        : unit === "g"
          ? "PER_100_G"
          : "UNKNOWN",
    ingredientsText:
      typeof p.ingredients_text === "string" ? p.ingredients_text : "",
    countries: Array.isArray(p.countries_tags) ? p.countries_tags : [],
    allergens: Array.isArray(p.allergens_tags) ? p.allergens_tags : [],
    origins: [],
    manufacturingPlaces: [],
    labels: [],
    additives: [],
    missingFields: [],
    referenceEligible: false,
    sourceUrl: `https://world.openfoodfacts.org/product/${p.code}`,
    retrievedAt:
      date && Number.isFinite(date.getTime()) ? date.toISOString() : now,
    normalizationVersion: 2,
    packageQuantity: quantity,
    packageUnit:
      quantity && ["g", "ml"].includes(p.product_quantity_unit)
        ? p.product_quantity_unit
        : null,
  });
  return parsed.success ? parsed.data : null;
}
/**
 * Cari produk sekategori di Open Food Facts (khusus Indonesia).
 * Hasilnya di-cache, request yang sama lagi jalan ditungguin bareng (ga dobel),
 * dan kalau sumbernya error, istirahat dulu sebentar biar ga nembak terus.
 */
async function discover(tag: string): Promise<CatalogueProduct[]> {
  if ((failedSources.get(tag) ?? 0) > Date.now())
    throw Error("Catalogue temporarily unavailable");
  const hit = liveCache.get(tag);
  if (hit && hit.until > Date.now()) return hit.rows;
  if (pending.has(tag)) return pending.get(tag)!;
  const task = (async () => {
    await enforceRequestLimit("alternatives-off-global", 6);
    const url = new URL("https://world.openfoodfacts.org/api/v2/search");
    url.search = new URLSearchParams({
      countries_tags_en: "indonesia",
      categories_tags_en: tag,
      page_size: "60",
      fields:
        "code,product_name,brands,serving_size,product_quantity,product_quantity_unit,nutrition_data_per,nutriments,ingredients_text,allergens_tags,countries_tags,last_modified_t,obsolete",
    }).toString();
    const r = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(7000),
      headers: {
        "User-Agent": "NutriLens/1.0 (https://github.com/Stevyussz/NutriLens)",
        Accept: "application/json",
      },
    });
    if (!r.ok) throw Error("Catalogue unavailable");
    const reader = r.body?.getReader();
    if (!reader) throw Error("Empty catalogue");
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const v = await reader.read();
      if (v.done) break;
      bytes += v.value.length;
      if (bytes > 1500000) {
        await reader.cancel();
        throw Error("Catalogue too large");
      }
      chunks.push(v.value);
    }
    const json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!Array.isArray(json.products)) throw Error("Invalid catalogue");
    const rows = json.products.slice(0, 60).flatMap((p: unknown) => {
      const v = liveCatalogueProduct(p, new Date().toISOString());
      return v ? [v] : [];
    });
    if (liveCache.size >= 20) liveCache.delete(liveCache.keys().next().value!);
    liveCache.set(tag, { until: Date.now() + 900000, rows });
    return rows;
  })();
  pending.set(tag, task);
  try {
    return await task;
  } catch (error) {
    failedSources.set(tag, Date.now() + 30000);
    throw error;
  } finally {
    pending.delete(tag);
  }
}
const aiSuggestionsSchema: Schema = {
  type: Type.OBJECT,
  required: ["suggestions"],
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: [
          "name",
          "brand",
          "estimatedSugarRange",
          "whyBetter",
          "whatToCheck",
        ],
        properties: {
          name: { type: Type.STRING },
          brand: { type: Type.STRING },
          estimatedSugarRange: { type: Type.STRING },
          whyBetter: { type: Type.STRING },
          whatToCheck: { type: Type.STRING },
        },
      },
    },
  },
};

/**
 * Saat katalog lokal belum punya cukup pembanding (mis. produk minimarket Indonesia yang belum lengkap di Open Food Facts),
 * minta AI menyarankan 3 produk nyata yang mudah dicari di minimarket Indonesia (Alfamart/Indomaret) dengan gula lebih rendah.
 * Hasil ini SELALU ditandai sebagai "Saran AI · Cocokkan label di rak", bukan angka katalog terverifikasi.
 */
async function suggestMinimarketAlternatives(
  review: PhotoReview,
  health: HealthProfile,
  comparison: { size: number; unit: "g" | "ml" } | null,
): Promise<AiAlternativeSuggestion[]> {
  if (!aiAvailable()) return [];
  const sugar = review.nutrition.sugarGrams;
  if (sugar === null || sugar <= 0) return [];
  const displayName = photoDisplayName(review);
  const packSugar =
    review.servingsPerContainer !== null
      ? sugar * review.servingsPerContainer
      : sugar;
  const sizeLabel = comparison
    ? `${decimal(comparison.size)} ${comparison.unit}`
    : review.evidence.servingText || "1 kemasan";
  const allergiesNote = health.allergies.length
    ? `PENTING: pengguna alergi terhadap ${health.allergies.join(", ")}; JANGAN sarankan produk yang mengandung alergen tersebut.`
    : "Tidak ada alergi tercatat.";
  const conditionsNote = health.conditions.length
    ? `Kondisi kesehatan profil: ${health.conditions.join(", ")}.`
    : "";
  try {
    const raw = await generateStructuredJson(
      `Pengguna baru memindai produk pasar Indonesia: "${displayName}" (kategori: ${review.category}, ukuran: ${sizeLabel}, gula: ${decimal(packSugar)} g, natrium: ${review.nutrition.sodiumMg ?? "tidak diketahui"} mg). ` +
        `${allergiesNote} ${conditionsNote} ` +
        `Berikan TEPAT 3 produk pengganti NYATA yang mudah dibeli di Alfamart/Indomaret dalam BENTUK & KATEGORI SAMA persis (jika produk asal minuman siap minum botol/kaleng ml, wajib sarankan minuman siap minum botol/kaleng ml juga — JANGAN bubuk/sachet!). ` +
        `Prioritaskan produk dengan gula jauh lebih rendah dari ${decimal(packSugar)} g (termasuk opsi 0 g / unsweetened / less sugar). Jangan sarankan varian yang sama dengan produk asal. ` +
        `Format tiap field singkat padat (maks 180 karakter per kalimat): ` +
        `- estimatedSugarRange: kisaran gula singkat (contoh "0 g gula · tanpa gula tambahan" atau "±4–6 g gula / botol · cek label") ` +
        `- whyBetter: 1 kalimat tegas kenapa lebih baik (mis. tanpa krimer nabati / hemat >50% gula) ` +
        `- whatToCheck: 1 tips singkat yang dicek di rak (mis. pilih tulisan Unsweetened/Less Sugar, cek alergen susu).`,
      aiSuggestionsSchema,
      [],
      12000,
    );
    const parsed = raw as { suggestions?: unknown[] };
    if (!Array.isArray(parsed?.suggestions)) return [];
    const out: AiAlternativeSuggestion[] = [];
    for (const item of parsed.suggestions.slice(0, 3)) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const normalized = {
        name: String(obj.name ?? "").trim().slice(0, 180),
        brand: String(obj.brand ?? "").trim().slice(0, 100),
        estimatedSugarRange: String(obj.estimatedSugarRange ?? "")
          .trim()
          .slice(0, 100),
        whyBetter: String(obj.whyBetter ?? "").trim().slice(0, 260),
        whatToCheck: String(obj.whatToCheck ?? "").trim().slice(0, 260),
      };
      const check = aiAlternativeSuggestionSchema.safeParse(normalized);
      if (!check.success) continue;
      if (
        health.allergies.length &&
        allergyConflict(
          `${check.data.name} ${check.data.brand} ${check.data.whyBetter}`,
          health.allergies,
        )
      )
        continue;
      out.push(check.data);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Gabungan semua sumber pembanding: katalog lokal di Mongo + Open Food Facts + foto yang pernah discan user
 * + saran pembanding minimarket AI (dilabeli eksplisit) bila katalog komunitas belum mencukupi.
 */
export async function findPhotoAlternatives(
  db: Db,
  review: PhotoReview,
  health: HealthProfile,
  userId?: ObjectId,
): Promise<PhotoAlternatives> {
  const comp = photoComparison(review);
  const family = comp ? productFamily(review.name, comp.unit) : null;
  if (
    photoDecision(review, health).needsVision ||
    review.nutrition.sugarGrams === null ||
    allergyConflict(review.ingredientsText, health.allergies)
  )
    return rankAlternatives(review, health, []);
  if (!family) {
    const base = rankAlternatives(review, health, []);
    if (review.name.trim() && review.nutrition.sugarGrams > 0) {
      const aiSuggestions = await suggestMinimarketAlternatives(
        review,
        health,
        comp,
      );
      if (aiSuggestions.length) {
        return photoAlternativesSchema.parse({
          ...base,
          status: "NO_MATCH",
          title: "Belum ada pembanding di katalog, ini saran alternatif di rak.",
          action:
            "Produk di bawah adalah saran AI yang umum dijual di minimarket Indonesia. Selalu cocokkan tabel gizi & komposisi langsung di kemasan sebelum membeli.",
          aiSuggestions,
          warnings: [
            "Saran alternatif AI bukan data katalog terverifikasi; cocokkan lagi gram gula dan alergen di kemasan asli.",
          ],
        });
      }
    }
    return base;
  }
  const [local, live] = await Promise.allSettled([
    db
      .collection("product_catalogue")
      .find({ name: family.pattern }, { projection: { _id: 0 } })
      .limit(1500)
      .toArray(),
    discover(family.tag),
  ]);
  const rows: CatalogueProduct[] = [];
  if (local.status === "fulfilled")
    for (const p of local.value) {
      const v = catalogueSchema.safeParse(p);
      if (v.success) rows.push(v.data);
    }
  if (live.status === "fulfilled") {
    rows.push(...live.value);
    if (live.value.length) {
      // Simpan produk Indonesia terverifikasi dari katalog live ke MongoDB agar database terus berkembang.
      void cacheVerifiedLiveCatalogue(db, live.value).catch(() => {});
    }
  }
  const result = rankAlternatives(review, health, rows);
  if (userId && !["NEED_LABEL", "ALLERGY_ALERT"].includes(result.status)) {
    const history = await db
      .collection("scan_history")
      .find(
        { userId, photoResult: { $exists: true } },
        { projection: { _id: 1, photoResult: 1, createdAt: 1 } },
      )
      .sort({ createdAt: -1 })
      .limit(40)
      .toArray();
    const fromPhotos = history.flatMap((row) => {
      const parsed = photoReviewSchema.safeParse(row.photoResult);
      if (!parsed.success) return [];
      const date =
        row.createdAt instanceof Date ? row.createdAt.toISOString() : "";
      const value = scannedAlternative(
        review,
        reconcilePhotoReading(parsed.data),
        health,
        row._id.toString(),
        date,
      );
      return value ? [value] : [];
    });
    const merged = [...fromPhotos, ...result.candidates];
    const distinct = new Map<string, PhotoAlternative>();
    for (const p of merged) {
      const key = fold(p.brand + " " + p.name);
      if (!distinct.has(key)) distinct.set(key, p);
    }
    result.candidates = [...distinct.values()]
      .sort(
        (a, b) =>
          a.tradeoffs.filter((t) => /lebih tinggi|lebih rendah/.test(t))
            .length -
            b.tradeoffs.filter((t) => /lebih tinggi|lebih rendah/.test(t))
              .length || a.sugarGrams - b.sugarGrams,
      )
      .slice(0, 3);
    if (result.candidates.length) {
      result.status = "FOUND";
      result.title = "Ada pilihan sejenis dengan gula lebih sedikit.";
      result.action = `${result.candidates[0].brand} ${result.candidates[0].name} bisa kamu bandingkan untuk mengurangi gula. Lihat juga kekurangannya sebelum membeli.`;
    }
  }
  const liveCodes = new Set(
    live.status === "fulfilled" ? live.value.map((p) => p.providerCode) : [],
  );
  for (const p of result.candidates)
    if (liveCodes.has(p.id)) p.sourceKind = "LIVE_CATALOGUE";

  // Jika katalog komunitas belum punya cukup pembanding (< 2), lengkapi dengan saran produk minimarket Indonesia dari AI.
  if (
    result.candidates.length < 2 &&
    !["NEED_LABEL", "ALLERGY_ALERT"].includes(result.status) &&
    review.nutrition.sugarGrams > 0
  ) {
    const aiSuggestions = await suggestMinimarketAlternatives(
      review,
      health,
      comp,
    );
    if (aiSuggestions.length) {
      result.aiSuggestions = aiSuggestions;
      if (!result.candidates.length) {
        result.title = "Rekomendasi alternatif lebih rendah gula di minimarket.";
        result.action = `Katalog komunitas belum memuat pembanding ${family.id} dengan data gula lebih rendah. Berikut ${aiSuggestions.length} alternatif sejenis yang bisa kamu cek langsung di rak (cocokkan kembali label gizinya).`;
      }
    }
  }

  if (live.status === "rejected" && !result.aiSuggestions?.length)
    result.warnings.push(
      "Katalog internet belum tersedia. Pembanding yang tampil memakai data tersimpan yang memenuhi syarat; periksa sumber dan tanggalnya.",
    );
  result.warnings.push(
    "Data katalog komunitas dan saran AI bukan verifikasi formula atau stok di toko. Cocokkan lagi label produk yang akan dibeli.",
  );
  return photoAlternativesSchema.parse(result);
}

/** Jadiin hasil scan user yang lain sebagai pembanding, asal satuannya sama dan angkanya dari vision/dikoreksi user. */
export function scannedAlternative(
  review: PhotoReview,
  other: PhotoReview,
  health: HealthProfile,
  id: string,
  date: string,
): PhotoAlternative | null {
  const target = photoComparison(review),
    source = photoComparison(other);
  if (
    !target ||
    !source ||
    target.unit !== source.unit ||
    (other.engine === "LOCAL_OCR" && !other.userCorrected)
  )
    return null;
  const family = productFamily(review.name, target.unit);
  if (
    !family ||
    productFamily(other.name, source.unit)?.id !== family.id ||
    candidateMatch(review, other.name, other.brand) === "NAME_VARIANT"
  )
    return null;
  if (
    review.nutrition.sugarGrams === null ||
    other.nutrition.sugarGrams === null ||
    !other.servingSizeGrams ||
    !review.servingSizeGrams
  )
    return null;
  if (
    Date.now() - Date.parse(date) > 365 * 86400000 ||
    Date.parse(date) > Date.now() ||
    !Number.isFinite(Date.parse(date))
  )
    return null;
  if (
    health.allergies.length &&
    (!other.ingredientsText ||
      allergyConflict(other.ingredientsText, health.allergies))
  )
    return null;
  const factor = target.size / other.servingSizeGrams;
  const sugar = other.nutrition.sugarGrams * factor;
  const original =
    (review.nutrition.sugarGrams * target.size) / review.servingSizeGrams;
  if (
    original - sugar < target.size * 0.001 ||
    (sugar * 100) / target.size > 100
  )
    return null;
  const n = (key: keyof typeof other.nutrition) =>
    other.nutrition[key] === null
      ? null
      : Math.round(other.nutrition[key]! * factor * 100) / 100;
  const tradeoffs: string[] = [];
  for (const [key, label] of [
    ["sodiumMg", "Natrium"],
    ["saturatedFatGrams", "Lemak jenuh"],
    ["proteinGrams", "Protein"],
  ] as const) {
    const v = n(key),
      originalValue =
        review.nutrition[key] === null
          ? null
          : (review.nutrition[key]! * target.size) / review.servingSizeGrams;
    if (v === null || originalValue === null)
      tradeoffs.push(`${label} belum cukup lengkap untuk dibandingkan.`);
    else if (key === "proteinGrams" ? v < originalValue : v > originalValue)
      tradeoffs.push(
        `${label} ${key === "proteinGrams" ? "lebih rendah" : "lebih tinggi"}: ${decimal(v)} ${key === "sodiumMg" ? "mg" : "g"} dibanding ${decimal(originalValue)} ${key === "sodiumMg" ? "mg" : "g"}.`,
      );
  }
  tradeoffs.push(
    "Pembanding berasal dari foto milikmu; bacaan dan perubahan formula tetap perlu dicocokkan dengan kemasan.",
  );
  const pack =
    other.servingsPerContainer === null
      ? null
      : other.servingSizeGrams * other.servingsPerContainer;
  return {
    id: `scan-${id}`,
    barcode: null,
    name: other.name,
    brand: other.brand,
    family: family.id,
    unit: target.unit,
    comparisonSize: target.size,
    sugarGrams: Math.round(sugar * 100) / 100,
    originalSugarGrams: original,
    reductionPercent: Math.round(((original - sugar) / original) * 1000) / 10,
    sodiumMg: n("sodiumMg"),
    saturatedFatGrams: n("saturatedFatGrams"),
    proteinGrams: n("proteinGrams"),
    reasons: [
      `${decimal(sugar)} g gula dibanding ${decimal(original)} g pada ${decimal(target.size)} ${target.unit}.`,
    ],
    tradeoffs,
    sourceKind: "OWN_SCAN",
    sourceUrl: `/scanner?history=${id}`,
    sourceDate: date,
    packageQuantity: pack,
    packageUnit: pack === null ? null : source.unit,
  };
}

/** Bikin data minimal buat nyari harga pembanding. Ukuran kemasan cuma dipake buat harga, ga dijadiin angka gizi. */
export function alternativePriceProduct(
  candidate: PhotoAlternative,
  category: PhotoReview["category"],
) {
  return {
    name: candidate.name,
    brand: candidate.brand,
    category,
    providerCode: candidate.barcode ?? undefined,
    servingSizeGrams: candidate.packageQuantity,
    servingsPerContainer: candidate.packageQuantity ? 1 : null,
    evidence: {
      servingText:
        candidate.packageQuantity && candidate.packageUnit
          ? `${candidate.packageQuantity} ${candidate.packageUnit}`
          : null,
    },
  };
}
