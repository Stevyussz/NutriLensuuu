import { upload } from "@vercel/blob/client";
import { z } from "zod";
import { requestApi } from "./browser-api";

const CLIENT_MAX_EDGE = 1600;
const CLIENT_COMPRESS_THRESHOLD_BYTES = 350 * 1024;
const CLIENT_UPLOAD_TIMEOUT_MS = 25000;

/**
 * Kompresi foto HP di browser sebelum diunggah (maks sisi 1600 px, JPEG q=0.84).
 * Foto 4–5 MB menyusut jadi ~120–250 KB sehingga upload seluler & baca vision jauh lebih cepat.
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

/** Di Docker foto dikirim langsung (multipart). Di Vercel body request dibatasi, jadi foto dikompresi & di-upload paralel ke Blob privat. */
export async function preparePhotoRequest(
  form: FormData,
): Promise<FormData | string> {
  const entries = form.getAll("image");
  const files: File[] = [];
  for (const entry of entries) {
    if (!(entry instanceof File)) throw new Error("Foto tidak valid.");
    files.push(await compressPhotoForUpload(entry));
  }

  const config = await requestApi(
    "/api/scan-uploads",
    z.object({ enabled: z.boolean(), owner: z.string() }),
    { timeoutMs: 12000 },
  ).catch(() => ({ enabled: false, owner: "" }));
  if (!config.enabled) {
    const compact = new FormData();
    for (const file of files) compact.append("image", file);
    return compact;
  }

  const items = files.map((file) => {
    const extension =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
    return {
      file,
      pathname: `scans/${config.owner}/${crypto.randomUUID()}.${extension}`,
    };
  });
  const paths = items.map((item) => item.pathname);

  try {
    await Promise.all(
      items.map(({ file, pathname }) =>
        upload(pathname, file, {
          access: "private",
          handleUploadUrl: "/api/scan-uploads",
          contentType: file.type || "image/jpeg",
          abortSignal:
            typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
              ? AbortSignal.timeout(CLIENT_UPLOAD_TIMEOUT_MS)
              : undefined,
        }),
      ),
    );
    return JSON.stringify({ uploads: paths });
  } catch (error) {
    if (paths.length)
      await fetch("/api/scan-uploads", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploads: paths }),
      }).catch(() => {});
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
