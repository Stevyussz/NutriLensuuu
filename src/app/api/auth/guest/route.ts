import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/core/db/client";
import { defaultHealth, type User } from "@/core/db/collections";
import { createSession, requireUser } from "@/core/security/session";
import { apiError, assertOrigin, HttpError } from "@/core/security/http";
import { enforceClientLimit } from "@/core/security/shared-rate-limiter";
import { randomBytes } from "node:crypto";
import { cleanupExpiredGuestsOccasionally } from "@/core/db/guest-cleanup";
/**
 * POST /api/auth/guest: mulai pakai app tanpa daftar.
 * Kalau udah punya sesi, langsung lanjut. Kalau belum, bikin user GUEST + sesi 24 jam.
 */
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    await enforceClientLimit(request, "guest", 20);
    try {
      await requireUser();
      return NextResponse.json({ success: true, redirect: "/scanner" });
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 401)) throw error;
    }
    const db = await getDb();
    const _id = new ObjectId();
    await db.collection<User>("users").insertOne({
      _id,
      email: `guest-${randomBytes(12).toString("hex")}@session.invalid`,
      name: "Pengguna BongkarLabel",
      passwordHash: "",
      role: "GUEST",
      healthProfile: { ...defaultHealth },
      createdAt: new Date(),
      profileVersion: 1,
    });
    await createSession(_id, request);
    // Sekalian beresin akun tamu lama (paling sering sejam sekali, ga nungguin hasilnya).
    cleanupExpiredGuestsOccasionally(db);
    return NextResponse.json({ success: true, redirect: "/scanner" });
  } catch (e) {
    return apiError(e);
  }
}
