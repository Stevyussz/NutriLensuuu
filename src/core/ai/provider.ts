import { requestViaSocket } from "./router-transport";
import { GoogleGenAI, MediaResolution, type Schema } from "@google/genai";
import { geminiCandidateModels, geminiModel } from "./model";

export function usesRouter() {
  return Boolean(
    process.env.NINE_ROUTER_BASE_URL?.trim() || process.env.NINE_ROUTER_API_KEY,
  );
}
export function hasDirectGemini() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}
export function aiAvailable() {
  return (
    (usesRouter() &&
      Boolean(
        process.env.NINE_ROUTER_BASE_URL?.trim() &&
        process.env.NINE_ROUTER_API_KEY,
      )) ||
    hasDirectGemini()
  );
}
export function aiProviderLabel() {
  return usesRouter() ? "9Router" : "Gemini";
}
export function aiIdentity() {
  return usesRouter()
    ? `9router:${process.env.NINE_ROUTER_BASE_URL}:${process.env.NINE_ROUTER_MODEL || "ag/gemini-3.8-flash-low"}`
    : `gemini:${geminiModel()}`;
}

/** Ubah schema format Gemini jadi JSON Schema biasa, buat provider lain yang kompatibel OpenAI. */
export function jsonContract(schema: Schema): Record<string, unknown> {
  const { nullable, type, properties, items, ...rest } = schema;
  const converted: Record<string, unknown> = {
    ...rest,
    ...(type
      ? {
          type: nullable
            ? [String(type).toLowerCase(), "null"]
            : String(type).toLowerCase(),
        }
      : {}),
  };
  if (properties) {
    converted.properties = Object.fromEntries(
      Object.entries(properties).map(([k, v]) => [k, jsonContract(v)]),
    );
    converted.additionalProperties = false;
  }
  if (items) converted.items = jsonContract(items);
  return converted;
}

/** Normalisasi URL 9Router: otomatis lengkapi /v1 dan naikkan http->https untuk domain publik tanpa port. */
export function normalizeRouterEndpoint(
  raw: string,
  hasSocket = false,
): string {
  const base = new URL(raw.trim());
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password
  )
    throw new Error("Invalid router endpoint");
  const isLocal =
    /^(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      base.hostname,
    );
  if (!hasSocket && base.protocol === "http:" && !base.port && !isLocal) {
    base.protocol = "https:";
  }
  if (base.pathname === "" || base.pathname === "/") {
    base.pathname = "/v1";
  }
  return `${base.href.replace(/\/$/, "")}/chat/completions`;
}

/** Ekstrak objek JSON murni walaupun gateway menyertakan kalimat pengantar atau pagar markdown ```json. */
export function parseRouterJsonContent(raw: string): unknown {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(raw.slice(start, end + 1));
    }
    throw new Error("Router returned malformed JSON content");
  }
}

function reassembleSseContent(sseText: string): string {
  let combined = "";
  for (const line of sseText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const chunk = JSON.parse(data);
      const delta = chunk.choices?.[0]?.delta?.content;
      if (typeof delta === "string") combined += delta;
    } catch {
      // Abaikan baris komentar/keepalive SSE yang bukan JSON.
    }
  }
  return combined;
}

/** Panggil Gemini API langsung dengan fallback otomatis antar model cepat bila model utama sibuk (404/429/503). */
async function generateViaGemini(
  prompt: string,
  schema: Schema,
  images: { bytes: Uint8Array; mime: string }[],
  timeoutMs: number,
): Promise<unknown> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const models = geminiCandidateModels();
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (let idx = 0; idx < models.length; idx++) {
    const remaining = deadline - Date.now();
    if (remaining < 2500) break;
    const perTryTimeout =
      idx === models.length - 1
        ? remaining
        : Math.min(remaining, Math.max(12000, Math.floor(remaining * 0.65)));
    try {
      const response = await ai.models.generateContent({
        model: models[idx],
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              ...images.map((image) => ({
                inlineData: {
                  data: Buffer.from(image.bytes).toString("base64"),
                  mimeType: image.mime,
                },
              })),
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature: 0,
          ...(images.length
            ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH }
            : {}),
          httpOptions: { timeout: perTryTimeout },
        },
      });
      const parsed: unknown = JSON.parse(response.text || "{}");
      return Array.isArray(parsed) && parsed.length === 1 ? parsed[0] : parsed;
    } catch (error) {
      lastError = error;
      const status =
        error && typeof error === "object" && "status" in error
          ? Number((error as { status: unknown }).status)
          : 0;
      if (![404, 429, 500, 502, 503, 504].includes(status)) throw error;
    }
  }
  throw lastError ?? new Error("Gemini request failed");
}

/**
 * Satu-satunya pintu buat manggil AI (Gemini atau gateway kompatibel OpenAI).
 * Cuma jalan di server. Error asli, API key, dan respons mentah ga pernah dikirim ke browser.
 */
export async function generateStructuredJson(
  prompt: string,
  schema: Schema,
  images: { bytes: Uint8Array; mime: string }[] = [],
  timeoutMs = 45000,
): Promise<unknown> {
  if (usesRouter()) {
    const socketPath = process.env.NINE_ROUTER_SOCKET_PATH?.trim() || "";
    const endpoint = normalizeRouterEndpoint(
      process.env.NINE_ROUTER_BASE_URL!,
      Boolean(socketPath),
    );
    const routerFetch: (
      url: string,
      options: RequestInit,
    ) => Promise<Response> = socketPath
      ? (url, options) =>
          requestViaSocket(
            socketPath,
            new URL(url).pathname,
            options.headers as Record<string, string>,
            options.body as string,
            timeoutMs,
          )
      : (url, options) => fetch(url, options);
    const routerStart = Date.now();
    try {
      const response = await routerFetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(
          hasDirectGemini() && !socketPath
            ? Math.min(timeoutMs, 15000)
            : timeoutMs,
        ),
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.NINE_ROUTER_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.NINE_ROUTER_MODEL || "ag/gemini-3.8-flash-low",
          stream: false,
          temperature: 0,
          max_tokens: 6000,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `Return ONLY a raw JSON object matching this contract with no prose and no markdown fences. ${JSON.stringify(jsonContract(schema))}`,
            },
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                ...images.map((image) => ({
                  type: "image_url",
                  image_url: {
                    url: `data:${image.mime};base64,${Buffer.from(image.bytes).toString("base64")}`,
                    detail: "high",
                  },
                })),
              ],
            },
          ],
        }),
      });
      if (!response.ok)
        throw Object.assign(new Error("Router request failed"), {
          status: response.status,
        });
      const text = await response.text();
      if (text.length > 2000000) throw new Error("Router response too large");
      if (text.trimStart().startsWith("data:")) {
        const assembled = reassembleSseContent(text);
        if (!assembled) throw new Error("Router returned empty SSE stream");
        return parseRouterJsonContent(assembled);
      }
      const payload = JSON.parse(text);
      const message = payload.choices?.[0]?.message;
      if (payload.choices?.[0]?.finish_reason === "length")
        throw new Error("Router response truncated");
      if (typeof message?.content !== "string")
        throw new Error("Router returned no JSON content");
      return parseRouterJsonContent(message.content);
    } catch (routerError) {
      if (hasDirectGemini() && !socketPath) {
        const remaining = Math.max(
          15000,
          timeoutMs - (Date.now() - routerStart),
        );
        return generateViaGemini(prompt, schema, images, remaining);
      }
      throw routerError;
    }
  }
  return generateViaGemini(prompt, schema, images, timeoutMs);
}
