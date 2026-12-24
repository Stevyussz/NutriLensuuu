import { createHash } from "node:crypto";
import type { Db, ObjectId } from "mongodb";
import type { PhotoReview } from "../ai/vision-contract";
import { catalogueSchema, type CatalogueProduct } from "./catalogue";
import { cleanPrimaryIngredientsText } from "../photo-ingredients";

export type CommunityObservation = {
  _id: string;
  productKey: string;
  name: string;
  brand: string;
  category: PhotoReview["category"];
  servingSizeGrams: number;
  servingUnit: "g" | "ml";
  servingsPerContainer: number | null;
  nutrition: PhotoReview["nutrition"];
  ingredientsText: string;
  sightings: number;
  observerHashes: string[];
  uniqueObservers: number;
  consistentSugar: boolean;
  verifiedByConsensus: boolean;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

function normalizeKeyPart(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildObservationKey(review: PhotoReview): {
  key: string;
  unit: "g" | "ml";
} | null {
  if (review.engine === "LOCAL_OCR") return null;
  if (review.visionReview?.status === "CONFLICT") return null;
  if (!review.name.trim() || review.name.trim().length < 3) return null;
  if (
    review.nutrition.sugarGrams === null ||
    review.servingSizeGrams === null ||
    review.servingSizeGrams <= 0
  )
    return null;
  const unitMatch = review.evidence.servingText
    ?.match(/\d[\d.,]*\s*(ml|gram|g)\b/i)?.[1]
    ?.toLowerCase();
  const unit: "g" | "ml" = unitMatch === "ml" ? "ml" : "g";
  const brandPart = normalizeKeyPart(review.brand);
  const namePart = normalizeKeyPart(review.name);
  if (!namePart) return null;
  const sizePart = String(Math.round(review.servingSizeGrams * 10) / 10);
  return {
    key: `${brandPart || "_"}|${namePart}|${sizePart}${unit}`,
    unit,
  };
}

export function hashObserver(userId: string): string {
  return createHash("sha256")
    .update(`nutrilens-observer:${userId}`)
    .digest("hex")
    .slice(0, 24);
}

/**
 * Evaluasi aturan anti-racun (Consensus Gate) secara murni:
 * butuh minimal 2 pengguna unik dengan angka gula konsisten (selisih <= 1 g)
 * sebelum observasi komunitas ditandai terverifikasi konsensus.
 */
export function mergeObservationState(
  existing: Pick<
    CommunityObservation,
    "observerHashes" | "nutrition" | "consistentSugar" | "sightings"
  > | null,
  observerHash: string,
  sugarGrams: number,
) {
  const prevHashes = existing?.observerHashes ?? [];
  const hashes = prevHashes.includes(observerHash)
    ? prevHashes
    : [...prevHashes, observerHash].slice(-25);
  const prevSugar = existing?.nutrition?.sugarGrams ?? null;
  const sugarMatches =
    prevSugar === null ? true : Math.abs(prevSugar - sugarGrams) <= 1.0;
  const consistentSugar = existing
    ? existing.consistentSugar && sugarMatches
    : true;
  const uniqueObservers = hashes.length;
  return {
    observerHashes: hashes,
    uniqueObservers,
    sightings: (existing?.sightings ?? 0) + 1,
    consistentSugar,
    verifiedByConsensus: uniqueObservers >= 2 && consistentSugar,
  };
}

/**
 * Catat observasi anonim hasil scan vision ke koleksi terpisah `community_observations`.
 * - Tidak menyimpan foto dan tidak menyimpan identitas pribadi (hanya hash satu arah).
 * - Tidak pernah langsung menimpa katalog terverifikasi (`product_catalogue`) agar kebal data poisoning.
 * - Bisa dipakai sebagai dataset terstruktur & evaluasi akurasi model seiring penggunaan nyata.
 */
export async function recordAnonymousObservation(
  db: Db,
  review: PhotoReview,
  userId: ObjectId,
): Promise<boolean> {
  const built = buildObservationKey(review);
  if (!built) return false;
  const observerHash = hashObserver(userId.toHexString());
  const col = db.collection<CommunityObservation>("community_observations");
  const existing = await col.findOne(
    { _id: built.key },
    {
      projection: {
        observerHashes: 1,
        nutrition: 1,
        consistentSugar: 1,
        sightings: 1,
      },
    },
  );
  const next = mergeObservationState(
    existing,
    observerHash,
    review.nutrition.sugarGrams!,
  );
  const now = new Date();
  const cleanedIngredients = cleanPrimaryIngredientsText(
    review.ingredientsText,
  );
  await col.updateOne(
    { _id: built.key },
    {
      $set: {
        productKey: built.key,
        name: review.name.trim().slice(0, 200),
        brand: review.brand.trim().slice(0, 120),
        category: review.category,
        servingSizeGrams: review.servingSizeGrams!,
        servingUnit: built.unit,
        servingsPerContainer: review.servingsPerContainer,
        nutrition: review.nutrition,
        ...(cleanedIngredients ? { ingredientsText: cleanedIngredients } : {}),
        sightings: next.sightings,
        observerHashes: next.observerHashes,
        uniqueObservers: next.uniqueObservers,
        consistentSugar: next.consistentSugar,
        verifiedByConsensus: next.verifiedByConsensus,
        lastSeenAt: now,
      },
      $setOnInsert: {
        firstSeenAt: now,
      },
    },
    { upsert: true },
  );
  return true;
}

/**
 * Perkaya koleksi `product_catalogue` secara otomatis ketika pencarian Open Food Facts live
 * menemukan produk Indonesia valid dengan data gizi lengkap, supaya pengguna berikutnya
 * langsung mendapat hasil dari database lokal tanpa menunggu ulang.
 */
export async function cacheVerifiedLiveCatalogue(
  db: Db,
  rows: CatalogueProduct[],
): Promise<number> {
  const valid = rows.filter(
    (p) =>
      catalogueSchema.safeParse(p).success &&
      p.nutrition.sugarGrams !== null &&
      p.name.trim().length >= 2 &&
      p.countries.some((c) => /^(?:en:)?indonesia$/i.test(c)),
  );
  if (!valid.length) return 0;
  const ops = valid.slice(0, 50).map((doc) => ({
    updateOne: {
      filter: { providerCode: doc.providerCode },
      update: { $set: doc },
      upsert: true,
    },
  }));
  const res = await db
    .collection("product_catalogue")
    .bulkWrite(ops, { ordered: false });
  return res.upsertedCount + res.modifiedCount;
}
