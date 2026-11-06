import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import { getDb } from "../db/client";
import { HttpError } from "./http";
import { enforceRateLimit, requestIp } from "./rate-limiter";

/**
 * Rate limit yang disimpen di Mongo, jadi semua instance Vercel ngitung di tempat yang sama.
 * Pake jendela waktu tetap (misal per menit) + $inc atomik biar ga ada race condition.
 */
export async function consumeSharedLimit(
  db: Db,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
) {
  const start = Math.floor(now / windowMs) * windowMs;
  const id = createHash("sha256")
    .update(`${key}:${start}:${windowMs}`)
    .digest("hex");
  const collection = db.collection<{
    _id: string;
    hits: number;
    expiresAt: Date;
  }>("request_limits");
  const update = () =>
    collection.findOneAndUpdate(
      { _id: id },
      {
        $inc: { hits: 1 },
        $setOnInsert: { expiresAt: new Date(start + windowMs) },
      },
      { upsert: true, returnDocument: "after" },
    );
  const row = await update().catch((error: unknown) => {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
    )
      return update();
    throw error;
  });
  if (!row || row.hits > limit)
    throw new HttpError(
      429,
      "Terlalu banyak permintaan. Tunggu satu menit lalu coba lagi.",
    );
}

export async function enforceRequestLimit(
  key: string,
  limit = 20,
  windowMs = 60000,
): Promise<void> {
  if (process.env.VERCEL !== "1") return enforceRateLimit(key, limit, windowMs);
  await consumeSharedLimit(await getDb(), key, limit, windowMs);
}

// Kalau app jalan langsung di Docker tanpa reverse proxy, IP asli pengunjung
// ga kebaca, jadi SEMUA orang masuk ke satu ember "direct". Batas 5x/menit bakal
// kepake bareng-bareng (misal pas beberapa juri nyoba barengan), makanya embernya
// digedein. Brute force ke satu akun tetap ketahan sama limit per email di login.
const SHARED_BUCKET_FACTOR = 10;

/** Limit per pengunjung (berdasarkan IP) buat route yang belum punya sesi, kayak login/daftar/guest. */
export async function enforceClientLimit(
  request: Request,
  scope: string,
  limit: number,
): Promise<void> {
  const ip = requestIp(request);
  await enforceRequestLimit(
    `${scope}:${ip}`,
    ip === "direct" ? limit * SHARED_BUCKET_FACTOR : limit,
  );
}
