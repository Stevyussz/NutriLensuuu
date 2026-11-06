import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError } from "./errors";
export { HttpError } from "./errors";
/**
 * Proteksi CSRF: request yang ngubah data harus punya header Origin dari alamat app kita sendiri.
 * Website lain ga bisa nyuruh browser user ngirim request atas nama dia.
 */
export function assertOrigin(request: Request): void {
  const platformOrigins =
    process.env.VERCEL === "1"
      ? [
          process.env.VERCEL_URL,
          process.env.VERCEL_BRANCH_URL,
          process.env.VERCEL_PROJECT_PRODUCTION_URL,
        ]
          .filter((host): host is string =>
            Boolean(host && /^[a-z0-9.-]+$/i.test(host)),
          )
          .map((host) => `https://${host}`)
      : [];
  const allowed = [
    ...platformOrigins,
    ...(
      process.env.APP_ORIGIN ??
      (process.env.VERCEL === "1" ? "" : "http://localhost:3000")
    ).split(","),
  ]
    .map((entry) => {
      try {
        return new URL(entry.trim()).origin;
      } catch {
        return null;
      }
    })
    .filter((o): o is string => Boolean(o));

  const origin = request.headers.get("origin");
  if (!origin || !allowed.includes(origin))
    throw new HttpError(
      403,
      "Asal permintaan tidak diizinkan. Muat ulang dari alamat aplikasi.",
    );
}
/** Baca body request sambil ngitung ukurannya. Kalau lewat batas langsung stop, biar server ga disuruh nampung file raksasa. */
export async function readBytes(
  request: Request,
  limit: number,
): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > limit)
    throw new HttpError(413, "Ukuran kiriman terlalu besar.");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new HttpError(413, "Ukuran kiriman terlalu besar.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
export async function readJson(request: Request): Promise<unknown> {
  try {
    return JSON.parse(
      new TextDecoder().decode(await readBytes(request, 64000)),
    ) as unknown;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "JSON tidak valid.");
  }
}
export function apiError(error: unknown) {
  if (error instanceof HttpError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  if (error instanceof ZodError)
    return NextResponse.json(
      {
        error: "Data tidak sesuai format. Periksa isian dan satuan.",
        fields: error.issues.map((i) => i.path.join(".")),
      },
      { status: 400 },
    );
  console.error(
    "Request failed:",
    error instanceof Error ? error.name : "UnknownError",
  );
  return NextResponse.json(
    {
      error:
        "Layanan belum tersedia. Periksa koneksi database atau coba kembali.",
    },
    { status: 503 },
  );
}
