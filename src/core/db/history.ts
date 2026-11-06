import type { Db, ObjectId } from "mongodb";
import { analysisSchema, type Analysis } from "../analysis-schema";
import { healthSchema, type HealthProfile } from "./collections";
/**
 * Simpen hasil analisis ke riwayat user. Kombinasi label+profil yang sama cuma di-update, bukan dobel.
 * Riwayat dibatesin 100 per user, sisanya yang paling lama dihapus. Fotonya sendiri ga pernah disimpen.
 */
export async function saveScanHistory(
  db: Db,
  userId: ObjectId,
  cacheKey: string,
  result: Analysis,
  health: HealthProfile,
) {
  await db.collection("scan_history").updateOne(
    { userId, cacheKey },
    {
      $set: {
        result: analysisSchema.parse(result),
        healthProfile: healthSchema.parse(health),
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
  const overflow = await db
    .collection("scan_history")
    .find({ userId }, { projection: { _id: 1 } })
    .sort({ createdAt: -1, _id: -1 })
    .skip(100)
    .toArray();
  if (overflow.length)
    await db
      .collection("scan_history")
      .deleteMany({ userId, _id: { $in: overflow.map((r) => r._id) } });
}
