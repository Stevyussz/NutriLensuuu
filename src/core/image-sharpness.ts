/**
 * Estimasi ketajaman foto secara deterministik di browser (Laplacian variance pada area tengah gambar).
 * Digunakan untuk mendeteksi foto tabel gizi/komposisi yang buram karena kamera HP terlalu dekat (< 12 cm).
 * Berjalan murni pada buffer RGBA kecil (~240 px) sehingga selesai < 10 ms dan tidak memblokir UI.
 */
export function estimateSharpness(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { variance: number; blurry: boolean } {
  if (width < 16 || height < 16 || rgba.length < width * height * 4) {
    return { variance: 0, blurry: false };
  }
  // Ambil area tengah 60% (tempat teks label biasanya berada) agar latar pinggir tidak mengganggu.
  const x0 = Math.max(1, Math.floor(width * 0.2));
  const x1 = Math.min(width - 2, Math.floor(width * 0.8));
  const y0 = Math.max(1, Math.floor(height * 0.2));
  const y1 = Math.min(height - 2, Math.floor(height * 0.8));

  const lum = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  };

  let count = 0;
  let sum = 0;
  let sumSq = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lap =
        4 * lum(x, y) -
        lum(x - 1, y) -
        lum(x + 1, y) -
        lum(x, y - 1) -
        lum(x, y + 1);
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (!count) return { variance: 0, blurry: false };
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  // Teks label yang tajam pada lebar ~240 px biasanya > 120; foto sangat blur/gagal fokus biasanya < 35.
  return {
    variance: Math.round(variance * 10) / 10,
    blurry: variance < 35,
  };
}

/** Hitung ketajaman langsung dari canvas foto yang baru dijepret (downscale ke maks 240 px). */
export function checkCanvasBlur(source: HTMLCanvasElement): {
  variance: number;
  blurry: boolean;
} {
  try {
    const maxEdge = Math.max(source.width, source.height);
    if (!maxEdge) return { variance: 0, blurry: false };
    const scale = Math.min(1, 240 / maxEdge);
    const w = Math.max(24, Math.round(source.width * scale));
    const h = Math.max(24, Math.round(source.height * scale));
    const probe = document.createElement("canvas");
    probe.width = w;
    probe.height = h;
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { variance: 0, blurry: false };
    ctx.drawImage(source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return estimateSharpness(data, w, h);
  } catch {
    return { variance: 0, blurry: false };
  }
}
