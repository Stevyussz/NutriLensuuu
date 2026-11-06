import type { Db, ObjectId } from "mongodb";

// Akun tamu cuma punya satu sesi 24 jam dan sesinya ga pernah diperpanjang.
// Jadi tamu yang umurnya udah lewat 3 hari pasti ga bisa dipake lagi.
const GUEST_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
// Dibatesin per putaran biar satu request ga kelamaan kalau sampahnya numpuk.
const BATCH_SIZE = 500;
// Dipanggil juga dari route guest, jadi jangan tiap request: cukup sejam sekali per proses.
const MIN_INTERVAL_MS = 60 * 60 * 1000;
let lastRun = 0;

/**
 * Hapus akun tamu yang udah kedaluwarsa beserta riwayat & sesinya.
 * Tiap kali orang klik "Mulai" tanpa sesi aktif, server bikin user GUEST baru.
 * Tanpa pembersihan, user + riwayat tamu (sampai 100 per orang) numpuk terus di DB.
 * Tamu yang udah daftar akun berubah jadi role USER, jadi ga ikut kehapus.
 * @returns jumlah akun tamu yang dihapus
 */
export async function cleanupExpiredGuests(
  db: Db,
  now = Date.now(),
): Promise<number> {
  const candidates = await db
    .collection<{ _id: ObjectId }>("users")
    .find(
      { role: "GUEST", createdAt: { $lt: new Date(now - GUEST_MAX_AGE_MS) } },
      { projection: { _id: 1 } },
    )
    .limit(BATCH_SIZE)
    .toArray();
  if (!candidates.length) return 0;
  const ids = candidates.map((user) => user._id);
  // Jaga-jaga: kalau ternyata masih ada sesi yang hidup, tamunya jangan dihapus dulu.
  const stillActive = new Set(
    (
      await db
        .collection("sessions")
        .find(
          { userId: { $in: ids }, expiresAt: { $gt: new Date(now) } },
          { projection: { userId: 1 } },
        )
        .toArray()
    ).map((session) => String(session.userId)),
  );
  const expired = ids.filter((id) => !stillActive.has(String(id)));
  if (!expired.length) return 0;
  // Riwayat dulu baru user-nya, biar ga ada riwayat yatim kalau prosesnya putus di tengah.
  await db.collection("scan_history").deleteMany({ userId: { $in: expired } });
  await db.collection("sessions").deleteMany({ userId: { $in: expired } });
  const removed = await db
    .collection("users")
    .deleteMany({ _id: { $in: expired }, role: "GUEST" });
  return removed.deletedCount;
}

/** Versi "sesekali aja" buat dipanggil dari request biasa. Errornya ditelen biar ga ganggu user. */
export function cleanupExpiredGuestsOccasionally(db: Db, now = Date.now()) {
  if (now - lastRun < MIN_INTERVAL_MS) return;
  lastRun = now;
  void cleanupExpiredGuests(db, now).catch((error: unknown) =>
    console.error(
      "Guest cleanup failed:",
      error instanceof Error ? error.name : "UnknownError",
    ),
  );
}
