import { HttpError } from "./http";
const windows = new Map<string, number[]>();
let lastSweep = 0;
/**
 * Rate limit sliding window di memori (dipake kalau ga di Vercel).
 * Tiap key nyimpen daftar waktu request; yang lebih tua dari window dibuang.
 * Jumlah key dibatesin 10.000 biar memori ga bisa dibanjirin penyerang.
 * Karena nyimpennya di memori proses, app-nya harus jalan 1 replika aja.
 */
export function enforceRateLimit(
  key: string,
  limit = 20,
  windowMs = 60000,
): void {
  const now = Date.now();
  if (now - lastSweep > 60000) {
    for (const [k, hits] of windows)
      if ((hits.at(-1) ?? 0) < now - 3600000) windows.delete(k);
    lastSweep = now;
  }
  const recent = (windows.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= limit || (!windows.has(key) && windows.size >= 10000))
    throw new HttpError(
      429,
      "Terlalu banyak permintaan. Tunggu satu menit lalu coba lagi.",
    );
  recent.push(now);
  windows.set(key, recent);
}
export function requestIp(request: Request): string {
  return process.env.TRUST_PROXY === "true" || process.env.VERCEL === "1"
    ? (request.headers
        .get("x-forwarded-for")
        ?.split(",")[0]
        ?.trim()
        .slice(0, 80) ?? "unknown")
    : "direct";
}
