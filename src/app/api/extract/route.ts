import { NextResponse } from "next/server";
import { requireUser } from "@/core/security/session";
import {
  assertOrigin,
  apiError,
  HttpError,
  readBytes,
  readJson,
} from "@/core/security/http";
import { enforceRequestLimit } from "@/core/security/shared-rate-limiter";
import { extractPhotoForReview } from "@/core/ai/photo-extraction";
import { getDb } from "@/core/db/client";
import { savePhotoHistory } from "@/core/db/photo-history";
import { recordAnonymousObservation } from "@/core/db/community-learning";
import { readUploadedPhotos, uploadPathsSchema } from "@/core/scan-uploads";
import {
  MAX_SCAN_PHOTOS,
  MAX_SCAN_UPLOAD_BYTES,
} from "@/core/scan-photo-limits";
export const maxDuration = 120;

/**
 * POST /api/extract: baca 1-6 foto label pake vision AI.
 * Foto bisa dateng langsung (multipart, di Docker) atau berupa path Blob (di Vercel).
 * Hasilnya langsung disimpen ke riwayat; kalau nyimpen gagal, hasil baca tetap dikirim.
 */
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = await requireUser();
    await enforceRequestLimit(`extract:${user._id}`, 8);
    const type = request.headers.get("content-type") ?? "";
    let images: Uint8Array[];
    if (type.startsWith("application/json")) {
      const { uploads } = uploadPathsSchema.parse(await readJson(request));
      images = await readUploadedPhotos(uploads, user._id.toHexString());
    } else {
      if (!type.startsWith("multipart/form-data"))
        throw new HttpError(415, "Unggah foto sebagai form-data.");
      const bytes = await readBytes(request, MAX_SCAN_UPLOAD_BYTES + 65536);
      const form = await new Request(request.url, {
        method: "POST",
        headers: { "content-type": type },
        body: Buffer.from(bytes),
      }).formData();
      const files = form.getAll("image");
      if (
        files.length < 1 ||
        files.length > MAX_SCAN_PHOTOS ||
        files.some((file) => !(file instanceof File))
      )
        throw new HttpError(
          400,
          `Pilih 1–${MAX_SCAN_PHOTOS} foto dari produk yang sama: depan kemasan, komposisi, dan informasi gizi.`,
        );
      images = await Promise.all(
        (files as File[]).map(
          async (file) => new Uint8Array(await file.arrayBuffer()),
        ),
      );
    }
    try {
      const review = await extractPhotoForReview(images);
      const db = await getDb();
      const historyId = await savePhotoHistory(
        db,
        user._id,
        review,
        user.healthProfile,
      ).catch(() => undefined);
      // Catat observasi anonim terpisah (anti data-poisoning) untuk memperkaya pengetahuan produk.
      void recordAnonymousObservation(db, review, user._id).catch(() => {});
      return NextResponse.json(
        { ...review, historyId },
        {
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        422,
        "Foto belum berhasil dibaca. Coba foto yang lebih tajam atau salin label sendiri; tidak ada angka yang disimpan atau dianalisis.",
      );
    }
  } catch (error) {
    return apiError(error);
  }
}
