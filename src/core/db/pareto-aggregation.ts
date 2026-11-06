import type { Db, Document } from "mongodb";
import { productSchema, type Product } from "./collections";
import { z } from "zod";
export const swapSchema = productSchema.extend({
  priceIdr: z.number().positive(),
  id: z.string(),
  jaccardFlavorSimilarity: z.number(),
  moneySavedIdr: z.number().nullable(),
  proteinPerThousandIdr: z.number(),
  dominated: z.boolean(),
});
export type Swap = z.infer<typeof swapSchema>;

/**
 * Nilai per sajian -> per 100 g. Dijaga pake $cond soalnya Mongo ga ngejamin urutan cek di $match,
 * jadi bisa aja kebagi 0 sebelum filter servingSizeGrams > 0 jalan.
 */
const per100 = (field: string) => ({
  $cond: [
    { $gt: ["$servingSizeGrams", 0] },
    { $multiply: [{ $divide: [field, "$servingSizeGrams"] }, 100] },
    null,
  ],
});

/**
 * Pipeline Mongo buat nyari produk pengganti. Semua jalan di database:
 * 1. Filter: kategori sama, gula per 100 g <= 75% produk asal, protein per 100 g >= produk asal, ada harga.
 *    Dibandingin per 100 g soalnya takaran saji tiap merek beda-beda (40 g vs 30 g), kalau disamain persis
 *    hampir ga ada kandidat yang lolos.
 *    Harga boleh dari toko (wajib ada link sumber) atau perkiraan per sajian. Harga toko tiap gerai beda-beda,
 *    jadi perkiraan tetep dipake buat ngurutin, tapi di UI ditandain "estimasi" & ga dihitung jadi penghematan.
 * 2. Hitung kemiripan bahan pake Jaccard = |irisan| / |gabungan|, minimal 0.35.
 * 3. Ambil 6 termurah per 100 g, terus $lookup buat buang yang "kalah telak" sama kandidat lain
 *    (lebih mahal, lebih manis, dan proteinnya lebih dikit, semuanya per 100 g). Sisanya = Pareto front.
 */
export function buildSwapPipeline(
  product: Product,
  _legacyBudget?: number,
): Document[] {
  // semua angka produk asal diubah ke per 100 g dulu
  const originSugar =
    (product.nutrition.sugarGrams / product.servingSizeGrams) * 100;
  const originProtein =
    (product.nutrition.proteinGrams / product.servingSizeGrams) * 100;
  const filters = {
    category: product.category,
    barcode: { $ne: product.barcode },
    "source.kind": { $in: ["OPEN_FOOD_FACTS", "LABEL"] },
    priceIdr: { $gt: 0 },
    $or: [
      {
        priceSource: "RETAILER",
        priceSourceUrl: { $type: "string", $regex: "^https?://" },
      },
      { priceSource: "ESTIMATE" },
    ],
    servingSizeGrams: { $gt: 0 },
    $expr: {
      $and: [
        { $lte: [per100("$nutrition.sugarGrams"), originSugar * 0.75] },
        { $gte: [per100("$nutrition.proteinGrams"), originProtein] },
      ],
    },
  };
  return [
    { $match: filters },
    {
      $addFields: {
        flavorIntersection: {
          $size: {
            $setIntersection: ["$flavorTags", { $literal: product.flavorTags }],
          },
        },
        flavorUnion: {
          $size: {
            $setUnion: ["$flavorTags", { $literal: product.flavorTags }],
          },
        },
        pricePer100g: per100("$priceIdr"),
        sugarPer100g: per100("$nutrition.sugarGrams"),
        proteinPer100g: per100("$nutrition.proteinGrams"),
        // selisih harga cuma dihitung kalau dua-duanya harga toko & takarannya sama, biar ga nyesatin
        moneySavedIdr:
          product.priceSource === "RETAILER" && product.priceIdr !== null
            ? {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$priceSource", "RETAILER"] },
                      { $eq: ["$servingSizeGrams", product.servingSizeGrams] },
                    ],
                  },
                  { $subtract: [product.priceIdr, "$priceIdr"] },
                  null,
                ],
              }
            : { $literal: null },
        proteinPerThousandIdr: {
          $cond: [
            { $gt: ["$priceIdr", 0] },
            {
              $multiply: [
                { $divide: ["$nutrition.proteinGrams", "$priceIdr"] },
                1000,
              ],
            },
            0,
          ],
        },
      },
    },
    {
      $addFields: {
        jaccardFlavorSimilarity: {
          $cond: [
            { $gt: ["$flavorUnion", 0] },
            { $divide: ["$flavorIntersection", "$flavorUnion"] },
            0,
          ],
        },
      },
    },
    { $match: { jaccardFlavorSimilarity: { $gte: 0.35 } } },
    {
      $sort: {
        pricePer100g: 1,
        jaccardFlavorSimilarity: -1,
        proteinPerThousandIdr: -1,
        barcode: 1,
      },
    },
    { $limit: 6 },
    {
      $lookup: {
        from: "products",
        let: {
          price: "$pricePer100g",
          sugar: "$sugarPer100g",
          protein: "$proteinPer100g",
          code: "$barcode",
        },
        pipeline: [
          { $match: filters },
          {
            $match: {
              $expr: {
                $and: [
                  { $ne: ["$barcode", "$$code"] },
                  { $lte: [per100("$priceIdr"), "$$price"] },
                  { $lte: [per100("$nutrition.sugarGrams"), "$$sugar"] },
                  { $gte: [per100("$nutrition.proteinGrams"), "$$protein"] },
                  {
                    $or: [
                      { $lt: [per100("$priceIdr"), "$$price"] },
                      { $lt: [per100("$nutrition.sugarGrams"), "$$sugar"] },
                      { $gt: [per100("$nutrition.proteinGrams"), "$$protein"] },
                    ],
                  },
                ],
              },
            },
          },
          {
            $addFields: {
              unionCount: {
                $size: {
                  $setUnion: ["$flavorTags", { $literal: product.flavorTags }],
                },
              },
              intersectionCount: {
                $size: {
                  $setIntersection: [
                    "$flavorTags",
                    { $literal: product.flavorTags },
                  ],
                },
              },
            },
          },
          {
            $match: {
              $expr: {
                $gte: [
                  {
                    $cond: [
                      { $gt: ["$unionCount", 0] },
                      { $divide: ["$intersectionCount", "$unionCount"] },
                      0,
                    ],
                  },
                  0.35,
                ],
              },
            },
          },
          { $limit: 1 },
          { $project: { _id: 1 } },
        ],
        as: "dominators",
      },
    },
    {
      $set: {
        id: { $toString: "$_id" },
        dominated: { $gt: [{ $size: "$dominators" }, 0] },
      },
    },
    {
      $unset: [
        "_id",
        "dominators",
        "flavorIntersection",
        "flavorUnion",
        "pricePer100g",
        "sugarPer100g",
        "proteinPer100g",
      ],
    },
  ];
}
/** Jalanin pipeline di atas terus validasi hasilnya pake Zod. */
export async function findSmartCandidateSwapsMongo(
  db: Db,
  product: Product,
  _legacyBudget?: number,
): Promise<Swap[]> {
  return z
    .array(swapSchema)
    .parse(
      await db
        .collection("products")
        .aggregate(buildSwapPipeline(product))
        .toArray(),
    );
}
/**
 * Hitung persentil gula & natrium dibanding produk lain sekategori, pake $facet (dua hitungan sekali jalan).
 * Kalau ga ada pembanding sama sekali, hasilnya null, bukan angka ngarang.
 */
export async function calculatePercentiles(db: Db, product: Product) {
  const pipeline: Document[] = [
    {
      $match: {
        category: product.category,
        barcode: { $ne: product.barcode },
        "source.kind": { $in: ["OPEN_FOOD_FACTS", "LABEL"] },
      },
    },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              sugarBelow: {
                $sum: {
                  $cond: [
                    {
                      $lte: [
                        "$nutrition.sugarGrams",
                        product.nutrition.sugarGrams,
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              sodiumBelow: {
                $sum: {
                  $cond: [
                    {
                      $lte: ["$nutrition.sodiumMg", product.nutrition.sodiumMg],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
      },
    },
    {
      $project: {
        _id: 0,
        population: { $ifNull: [{ $arrayElemAt: ["$totals.count", 0] }, 0] },
        sugarBelow: {
          $ifNull: [{ $arrayElemAt: ["$totals.sugarBelow", 0] }, 0],
        },
        sodiumBelow: {
          $ifNull: [{ $arrayElemAt: ["$totals.sodiumBelow", 0] }, 0],
        },
      },
    },
  ];
  const row = z
    .object({
      population: z.number(),
      sugarBelow: z.number(),
      sodiumBelow: z.number(),
    })
    .parse((await db.collection("products").aggregate(pipeline).toArray())[0]);
  return {
    population: row.population,
    sugarPercentileRank: row.population
      ? Math.round((row.sugarBelow / row.population) * 100)
      : null,
    sodiumPercentileRank: row.population
      ? Math.round((row.sodiumBelow / row.population) * 100)
      : null,
    basis:
      "Per sajian yang dicantumkan, ukuran sajian dapat berbeda; bukan sampel representatif pasar.",
  };
}
