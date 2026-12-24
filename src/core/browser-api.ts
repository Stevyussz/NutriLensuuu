import { z } from "zod";
/**
 * Helper fetch buat semua panggilan API dari browser.
 * Dilengkapi batas waktu (timeout) supaya UI ga pernah nyangkut selamanya,
 * serta parsing aman kalau proxy/gateway mengembalikan respons non-JSON (mis. 504).
 */
export async function requestApi<T>(
  path: string,
  schema: z.ZodType<T, unknown>,
  options?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const { timeoutMs = 65000, signal: callerSignal, ...rest } = options ?? {};
  const timeoutSignal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  const signal =
    callerSignal && timeoutSignal && "any" in AbortSignal
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : (callerSignal ?? timeoutSignal);

  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      signal,
      headers: {
        ...(rest.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...rest.headers,
      },
    });
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new Error(
        "Waktu tunggu habis — koneksi atau pembaca label sedang lambat. Silakan coba lagi.",
      );
    }
    throw new Error(
      "Gagal terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.",
    );
  }

  let data: unknown = null;
  const raw = await response.text();
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      if (!response.ok) {
        throw new Error(
          response.status === 504 || response.status === 502
            ? "Server membutuhkan waktu terlalu lama untuk membaca foto. Coba lagi dengan foto yang lebih ringkas."
            : "Permintaan gagal. Silakan coba lagi.",
        );
      }
      throw new Error("Respons server tidak dapat dibaca. Silakan coba lagi.");
    }
  }
  if (!response.ok) {
    const err = z.object({ error: z.string() }).safeParse(data);
    throw new Error(
      err.success ? err.data.error : "Permintaan gagal. Silakan coba lagi.",
    );
  }
  return schema.parse(data);
}
export const successSchema = z.object({
  success: z.boolean(),
  redirect: z.string().optional(),
  revokedCurrent: z.boolean().optional(),
});
