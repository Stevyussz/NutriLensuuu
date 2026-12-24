/** Model Gemini yang dipake. Defaultnya gemini-3.5-flash-lite (cepat & aktif), bisa diganti lewat env GEMINI_MODEL. */
export function geminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

/** Daftar kandidat model Gemini untuk fallback otomatis saat model utama kena 404/429/503. */
export function geminiCandidateModels(): string[] {
  const primary = geminiModel();
  const fallbacks = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
  return Array.from(new Set([primary, ...fallbacks]));
}
