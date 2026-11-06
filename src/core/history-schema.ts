import { z } from "zod";
import { HttpError } from "./security/errors";
import { analysisSchema } from "./analysis-schema";
import { healthSchema } from "./db/collections";
import { photoReviewSchema } from "./ai/vision-contract";
export const historyItemSchema = z
  .object({
    id: z.string().regex(/^[a-f0-9]{24}$/),
    name: z.string(),
    createdAt: z.string().datetime(),
    status: z.enum(["AMAN", "WASPADA", "HINDARI"]),
    sugarGrams: z.number().nullable(),
    sodiumMg: z.number().nullable(),
    kind: z.enum(["ANALYSIS", "PHOTO"]).default("ANALYSIS"),
    illustrative: z.boolean(),
    // true = baris lama yang formatnya udah ga cocok, cuma bisa dihapus
    legacy: z.boolean().default(false),
  })
  .strict();
export type HistoryItem = z.input<typeof historyItemSchema>;
export const historyListSchema = z
  .object({
    items: z.array(historyItemSchema),
    page: z.number(),
    pages: z.number(),
    total: z.number(),
  })
  .strict();
export const historyDetailSchema = z
  .object({
    id: z.string(),
    createdAt: z.string().datetime(),
    healthProfile: healthSchema,
    result: analysisSchema.optional(),
    photoResult: photoReviewSchema.optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.result) !== Boolean(value.photoResult),
    "Riwayat harus memuat satu jenis hasil.",
  );

/** Error buat riwayat dari versi lama yang udah ga bisa dibaca sama skema sekarang. */
export const legacyHistoryError = () =>
  new HttpError(
    410,
    "Hasil ini disimpan oleh versi lama aplikasi dan tidak bisa dibuka lagi. Hapus dari Riwayat lalu scan ulang produknya.",
  );
