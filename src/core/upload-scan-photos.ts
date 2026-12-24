import { upload } from "@vercel/blob/client";
import { z } from "zod";
import { requestApi } from "./browser-api";

const CLIENT_MAX_EDGE = 1600;
const CLIENT_COMPRESS_THRESHOLD_BYTES = 350 * 1024;
const CLIENT_UPLOAD_TIMEOUT_MS = 25000;

type UploadConfig = { enabled: boolean; owner: string };
type PreuploadEntry = {
  pathname?: string;
  controller: AbortController;
  promise: Promise<{ compressed: File; pathname: string | null }>;
};

let cachedConfig: { at: number; promise: Promise<UploadConfig> } | null = null;
const preuploads = new WeakMap<File, PreuploadEntry>();

function getUploadConfig(): Promise<UploadConfig> {
  const now = Date.now();
  if (cachedConfig && now - cachedConfig.at < 120000) {
    return cachedConfig.promise;
  }
  const promise = requestApi(
    "/api/scan-uploads",
    z.object({ enabled: z.boolean(), owner: z.string() }),
    { timeoutMs: 12000 },
  ).catch(() => {
    cachedConfig = null;
    return { enabled: false, owner: "" };
  });
  cachedConfig = { at: now, promise };
  return promise;
}

/**
 * Kompresi foto HP di browser sebelum diunggah (maks sisi 1600 px, JPEG q=0.84).
 * Foto 4–5 MB menyusut jadi ~40–200 KB sehingga upload seluler & baca vision jauh lebih cepat.
 * Kalau berkas gagal didekode (mis. file rusak/palsu), kembalikan file asli agar server tetap memvalidasi.
 */
async function compressPhotoForUpload(file: File): Promise<File> {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    file.size <= CLIENT_COMPRESS_THRESHOLD_BYTES
  ) {
    return file;
  }
  let url = "";
  try {
    url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode failed"));
      el.src = url;
    });
    const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
    if (!maxDim) return file;
    const scale = Math.min(1, CLIENT_MAX_EDGE / maxDim);
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.84),
    );
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "label";
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

async function uploadCompressedToBlob(
  file: File,
  owner: string,
  signal?: AbortSignal,
): Promise<string> {
  const extension =
    file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : "jpg";
  const pathname = `scans/${owner}/${crypto.randomUUID()}.${extension}`;
  const timeoutSignal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(CLIENT_UPLOAD_TIMEOUT_MS)
      : undefined;
  const combined =
    signal && timeoutSignal && "any" in AbortSignal
      ? AbortSignal.any([signal, timeoutSignal])
      : (signal ?? timeoutSignal);
  await upload(pathname, file, {
    access: "private",
    handleUploadUrl: "/api/scan-uploads",
    contentType: file.type || "image/jpeg",
    abortSignal: combined,
  });
  return pathname;
}

/**
 * Mulai kompresi & pre-upload foto di latar belakang seketika setelah dijepret/dipilih.
 * Jadi saat user masih memutar botol ke sisi berikutnya, foto sebelumnya sudah mendarat di server.
 */
export function preuploadScanPhoto(file: File): void {
  if (typeof window === "undefined" || preuploads.has(file)) return;
  const controller = new AbortController();
  const state: { pathname?: string } = {};
  const promise = (async () => {
    const [compressed, config] = await Promise.all([
      compressPhotoForUpload(file),
      getUploadConfig(),
    ]);
    if (controller.signal.aborted) {
      return { compressed, pathname: null };
    }
    if (!config.enabled || !config.owner) {
      return { compressed, pathname: null };
    }
    const pathname = await uploadCompressedToBlob(
      compressed,
      config.owner,
      controller.signal,
    );
    state.pathname = pathname;
    if (controller.signal.aborted) {
      void deleteTemporaryPaths([pathname]);
      return { compressed, pathname: null };
    }
    return { compressed, pathname };
  })();
  // Jangan biarkan unhandled rejection kalau pre-upload gagal sementara; akan di-retry saat submit.
  promise.catch(() => {});
  const entry: PreuploadEntry = {
    get pathname() {
      return state.pathname;
    },
    controller,
    promise,
  };
  preuploads.set(file, entry);
}

/** Batalkan & bersihkan foto sementara bila user membuang thumbnail sebelum analisis. */
export function cancelPreuploadedPhoto(file: File): void {
  const entry = preuploads.get(file);
  if (!entry) return;
  entry.controller.abort();
  preuploads.delete(file);
  if (entry.pathname) {
    void deleteTemporaryPaths([entry.pathname]);
  }
}

async function deleteTemporaryPaths(paths: string[]): Promise<void> {
  if (!paths.length) return;
  await fetch("/api/scan-uploads", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uploads: paths }),
  }).catch(() => {});
}

/**
 * Siapkan payload foto untuk POST /api/extract.
 * Foto yang sudah selesai pre-upload di latar belakang langsung dipakai ulang (0 ms tunggu upload);
 * yang belum selesai ditunggu paralel; yang sempat gagal di-retry bersih.
 */
export async function preparePhotoRequest(
  form: FormData,
): Promise<FormData | string> {
  const entries = form.getAll("image");
  const rawFiles: File[] = [];
  for (const entry of entries) {
    if (!(entry instanceof File)) throw new Error("Foto tidak valid.");
    rawFiles.push(entry);
  }

  const config = await getUploadConfig();
  if (!config.enabled || !config.owner) {
    const compact = new FormData();
    const compressedFiles = await Promise.all(
      rawFiles.map(async (file) => {
        const pre = preuploads.get(file);
        if (pre) {
          try {
            return (await pre.promise).compressed;
          } catch {
            // fallback ke kompresi langsung
          }
        }
        return compressPhotoForUpload(file);
      }),
    );
    for (const file of compressedFiles) compact.append("image", file);
    return compact;
  }

  const uploadedPaths: string[] = [];
  try {
    const resolvedPaths = await Promise.all(
      rawFiles.map(async (file) => {
        const pre = preuploads.get(file);
        // Pakai hasil pre-upload sekali saja (karena Blob dihapus server setelah dibaca /api/extract).
        preuploads.delete(file);
        if (pre && !pre.controller.signal.aborted) {
          try {
            const done = await pre.promise;
            if (done.pathname) {
              uploadedPaths.push(done.pathname);
              return done.pathname;
            }
          } catch {
            // Jika pre-upload latar belakang gagal (mis. sinyal sempat putus), unggah ulang bersih di bawah.
          }
        }
        const compressed = await compressPhotoForUpload(file);
        const pathname = await uploadCompressedToBlob(compressed, config.owner);
        uploadedPaths.push(pathname);
        return pathname;
      }),
    );
    return JSON.stringify({ uploads: resolvedPaths });
  } catch (error) {
    await deleteTemporaryPaths(uploadedPaths);
    if (
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new Error(
        "Pengunggahan foto terlalu lama. Periksa sinyal internet Anda lalu coba lagi.",
      );
    }
    throw new Error(
      "Foto gagal diunggah ke server. Periksa koneksi internet Anda lalu coba lagi.",
    );
  }
}
