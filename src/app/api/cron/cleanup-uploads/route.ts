import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupExpiredUploads } from "@/core/scan-uploads";
import { apiError } from "@/core/security/http";
import { getDb } from "@/core/db/client";
import { cleanupExpiredGuests } from "@/core/db/guest-cleanup";

export const maxDuration = 120;
/**
 * GET /api/cron/cleanup-uploads: dipanggil cron Vercel tiap hari jam 03.00 UTC.
 * Wajib bawa header Authorization = CRON_SECRET, dibandingin pake timingSafeEqual.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (
    !secret ||
    Buffer.byteLength(given) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    // Cron harian Vercel: hapus foto upload yang kedaluwarsa + akun tamu basi.
    const removed = await cleanupExpiredUploads();
    const removedGuests = await cleanupExpiredGuests(await getDb());
    return NextResponse.json(
      { removed, removedGuests },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
