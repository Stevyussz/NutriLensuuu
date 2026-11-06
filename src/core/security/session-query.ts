import type { Db } from "mongodb";
import type { User } from "../db/collections";

/**
 * Cari sesi yang masih berlaku + data user-nya sekaligus (pake $lookup), jadi cuma sekali bolak-balik ke DB.
 * Ga di-cache, biar kalau sesi dicabut/expired langsung kerasa saat itu juga.
 */
export async function findSessionUser(
  db: Db,
  hash: string,
  now = new Date(),
): Promise<User | null> {
  const users = await db
    .collection("sessions")
    .aggregate<User>([
      { $match: { tokenHash: hash, expiresAt: { $gt: now } } },
      { $limit: 1 },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: "$user" },
      { $replaceWith: "$user" },
    ])
    .toArray();
  return users[0] ?? null;
}
