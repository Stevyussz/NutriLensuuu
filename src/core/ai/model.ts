/** Model Gemini yang dipake. Defaultnya gemini-2.5-flash, bisa diganti lewat env GEMINI_MODEL. */
export function geminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
}
