import { reconcilePhotoReading } from "@/core/ai/vision-policy";
import { photoReviewSchema } from "@/core/ai/vision-contract";
import { NextResponse } from "next/server";
import { getDb } from "@/core/db/client";
import { requireUser } from "@/core/security/session";
import { apiError, HttpError } from "@/core/security/http";
import { photoDisplayName } from "@/core/photo-decision";
import {
  historyItemSchema,
  historyListSchema,
  type HistoryItem,
} from "@/core/history-schema";
import type { Document } from "mongodb";

/**
 * Ubah satu baris riwayat dari DB jadi item buat list.
 * Format data udah beberapa kali berubah, jadi baris lama bisa aja ga lolos
 * validasi. Dulu satu baris rusak bikin SATU halaman riwayat error semua.
 * Sekarang baris yang rusak tetap muncul (ditandai `legacy`) biar bisa dihapus.
 */
function toHistoryItem(row: Document): HistoryItem {
  const id = row._id.toHexString();
  const createdAt =
    row.createdAt instanceof Date
      ? row.createdAt.toISOString()
      : new Date(0).toISOString();
  try {
    if (row.photoResult) {
      const photo = reconcilePhotoReading(
        photoReviewSchema.parse(row.photoResult),
      );
      return historyItemSchema.parse({
        id,
        createdAt,
        kind: "PHOTO",
        name: photoDisplayName(photo),
        status: "WASPADA",
        sugarGrams: photo.nutrition.sugarGrams,
        sodiumMg: photo.nutrition.sodiumMg,
        illustrative: false,
      });
    }
    const product = row.result.extractedProductData;
    return historyItemSchema.parse({
      id,
      createdAt,
      kind: "ANALYSIS",
      name: product.name,
      status: row.result.aiVerdict.medicalStatus,
      sugarGrams: product.nutrition.sugarGrams,
      sodiumMg: product.nutrition.sodiumMg,
      illustrative: product.source.kind === "ILLUSTRATIVE_CASE",
    });
  } catch {
    return {
      id,
      createdAt,
      kind: row.photoResult ? "PHOTO" : "ANALYSIS",
      name: "Hasil dari versi lama aplikasi",
      status: "WASPADA",
      sugarGrams: null,
      sodiumMg: null,
      illustrative: false,
      legacy: true,
    };
  }
}
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const raw = new URL(request.url).searchParams.get("page") || "1";
    const search = (new URL(request.url).searchParams.get("q") ?? "").trim();
    if (search.length > 120)
      throw new HttpError(400, "Pencarian riwayat maksimal 120 karakter.");
    // Karakter regex di-escape dulu, biar input kayak "(" atau ".*" dicari apa adanya
    // dan ga bisa dipake buat bikin query regex yang berat.
    const pattern = {
      $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      $options: "i",
    };
    const filter = {
      userId: user._id,
      ...(search && {
        $or: [
          { "result.extractedProductData.name": pattern },
          { "photoResult.name": pattern },
          { "photoResult.brand": pattern },
        ],
      }),
    };
    if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1)
      throw new HttpError(400, "Halaman riwayat tidak valid.");
    const total = await db.collection("scan_history").countDocuments(filter);
    const pages = Math.max(1, Math.ceil(total / 8));
    const page = Math.min(Number(raw), pages);
    const rows = await db
      .collection("scan_history")
      .find(filter, {
        projection: {
          createdAt: 1,
          "result.extractedProductData.name": 1,
          "result.extractedProductData.nutrition": 1,
          "result.extractedProductData.source.kind": 1,
          "result.aiVerdict.medicalStatus": 1,
          photoResult: 1,
        },
      })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * 8)
      .limit(8)
      .toArray();
    return NextResponse.json(
      historyListSchema.parse({
        items: rows.map(toHistoryItem),
        page,
        pages,
        total,
      }),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return apiError(e);
  }
}
