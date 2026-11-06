import { saveScanHistory } from "@/core/db/history";
import { aiAvailable } from "@/core/ai/provider";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getDb } from "@/core/db/client";
import { productSchema, type Product } from "@/core/db/collections";
import { presetIds } from "@/core/db/presets";
import { requireUser } from "@/core/security/session";
import { enforceRequestLimit } from "@/core/security/shared-rate-limiter";
import {
  assertOrigin,
  apiError,
  readJson,
  HttpError,
} from "@/core/security/http";
import { extractWithGemini } from "@/core/ai/gemini-vision";
import { parseLocalLabelText } from "@/core/ai/local-parser";
import { analyzeProduct, scanCacheKey } from "@/core/scan-engine";
import { analysisSchema } from "@/core/analysis-schema";
export const maxDuration = 120;
const inputSchema = z.union([
  z.object({ presetId: z.enum(presetIds) }).strict(),
  z.object({ product: productSchema }).strict(),
  z.object({ text: z.string().min(20).max(20000) }).strict(),
]);
/**
 * POST /api/scan: analisis lengkap dari contoh, form label, atau teks label.
 * Alurnya: cek cache (24 jam) -> kalau ga ada, ekstrak data -> analyzeProduct -> simpen cache & riwayat.
 */
export async function POST(request: Request) {
  const started = performance.now();
  try {
    assertOrigin(request);
    const user = await requireUser();
    await enforceRequestLimit(`scan:${user._id}`, 15);
    const db = await getDb();
    // Foto ga boleh langsung ke sini. Harus lewat /api/extract dulu, terus user cek & konfirmasi angkanya.
    // Ditolak di awal biar server ga sempet baca body 5 MB yang ujung-ujungnya dibuang juga.
    if (request.headers.get("content-type")?.startsWith("multipart/form-data"))
      throw new HttpError(
        422,
        "Pembacaan foto memerlukan tahap tinjau hasil. Gunakan Foto kemasan, lalu cocokkan dan konfirmasi isian sebelum analisis.",
      );
    let payload: string;
    let product: Product | undefined;
    let text: string | undefined;
    const input = inputSchema.parse(await readJson(request));
    if ("presetId" in input) {
      // Contoh analisis: datanya udah di-seed ke DB dengan barcode "case-<id>".
      payload = `preset:${input.presetId}`;
      const found = await db
        .collection("products")
        .findOne(
          { barcode: `case-${input.presetId}` },
          { projection: { _id: 0 } },
        );
      if (!found)
        throw new HttpError(
          503,
          "Contoh analisis belum tersedia. Coba lagi atau isi label kemasan Anda.",
        );
      product = productSchema.parse(found);
    } else if ("product" in input) {
      // Isian form manual. Barcode & sumber sengaja dibikin di server, jadi user
      // ga bisa nimpa data produk asli cuma dengan ngirim barcode yang sama.
      const {
        name,
        brand,
        category,
        priceIdr,
        servingSizeGrams,
        flavorTags,
        nutrition,
        marketingClaims,
        orderedIngredients,
      } = input.product;
      payload = JSON.stringify({
        name,
        brand,
        category,
        priceIdr,
        servingSizeGrams,
        flavorTags,
        nutrition,
        marketingClaims,
        orderedIngredients,
      });
      product = productSchema.parse({
        ...input.product,
        barcode: `manual-${createHash("sha256").update(payload).digest("hex").slice(0, 32)}`,
        source: {
          kind: "USER_INPUT",
          url: null,
          retrievedAt: new Date().toISOString(),
          note: "Data disalin oleh pengguna dari label, bukan data penyedia yang telah diperiksa. Verifikasi kembali angka dan satuan.",
        },
        priceSource: "USER_INPUT",
        priceSourceUrl: null,
      });
    } else {
      // Teks label mentah (hasil copas). Spasi dirapiin dulu biar cache key-nya stabil.
      text = input.text
        .normalize("NFKC")
        .replace(/[ \t]+/g, " ")
        .trim();
      if (!/\d/.test(text))
        throw new HttpError(
          422,
          "Sertakan angka informasi gizi dan ukuran sajian. Daftar komposisi saja belum cukup untuk dianalisis.",
        );
      payload = text;
    }
    const key = scanCacheKey(payload, user.healthProfile);
    const cached = await db.collection("scan_caches").findOne({
      payloadSha256: key,
      createdAt: { $gt: new Date(Date.now() - 86400000) },
    });
    if (cached) {
      const result = analysisSchema.parse(cached.result);
      result.cacheHit = true;
      result.executionTimeMs = performance.now() - started;
      await saveScanHistory(db, user._id, key, result, user.healthProfile);
      return NextResponse.json(result, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    if (!product) {
      if (!aiAvailable()) {
        if (text)
          product = parseLocalLabelText(text, `text-${key.slice(0, 32)}`);
        else
          throw new HttpError(
            422,
            "Pembacaan foto otomatis belum tersedia. Gunakan Label lengkap atau contoh analisis.",
          );
      } else {
        try {
          product = await extractWithGemini({ text });
        } catch {
          if (text)
            product = parseLocalLabelText(text, `text-${key.slice(0, 32)}`);
          else
            throw new HttpError(
              422,
              "Label tidak dapat diekstrak dengan yakin. Foto ulang label gizi/komposisi atau isi formulir label lengkap.",
            );
        }
      }
    }
    const result = await analyzeProduct(db, product, user.healthProfile);
    result.executionTimeMs = performance.now() - started;
    await db.collection("scan_caches").updateOne(
      { payloadSha256: key },
      {
        $set: {
          payloadSha256: key,
          extractedProductData: result.extractedProductData,
          splittingAnalysis: result.splittingAnalysis,
          paretoSwaps: result.paretoSwaps,
          aiVerdict: result.aiVerdict,
          executionTimeMs: result.executionTimeMs,
          result,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
    await saveScanHistory(db, user._id, key, result, user.healthProfile);
    return NextResponse.json(analysisSchema.parse(result), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return apiError(e);
  }
}
