import { MongoClient, type Db } from "mongodb";
import { ensureIndexes } from "./collections";
const globalDb = globalThis as typeof globalThis & {
  mongoConnection?: Promise<MongoClient>;
  mongoIndexes?: Promise<void>;
};
/**
 * Ambil koneksi Mongo. Koneksinya disimpen di globalThis biar dipake ulang (ga bikin koneksi baru tiap request).
 * Kalau gagal connect, promise-nya direset biar request berikutnya nyoba lagi.
 */
export async function getDb(): Promise<Db> {
  if (!globalDb.mongoConnection) {
    globalDb.mongoConnection = new MongoClient(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      {
        maxPoolSize: process.env.VERCEL === "1" ? 5 : 20,
        maxIdleTimeMS: 60000,
        serverSelectionTimeoutMS: 5000,
      },
    )
      .connect()
      .catch((error: unknown) => {
        globalDb.mongoConnection = undefined;
        throw error;
      });
  }
  const client = await globalDb.mongoConnection;
  const db = client.db(process.env.MONGODB_DB ?? "bongkar_label");
  globalDb.mongoIndexes ??= ensureIndexes(db).catch((error: unknown) => {
    globalDb.mongoIndexes = undefined;
    throw error;
  });
  await globalDb.mongoIndexes;
  return db;
}
