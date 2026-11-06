/** Batas foto per scan. Dipake bareng di browser, API, dan validasi riwayat biar angkanya ga beda-beda. */
export const MAX_SCAN_PHOTOS = 6;
export const MAX_SCAN_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_SCAN_UPLOAD_BYTES = MAX_SCAN_PHOTOS * MAX_SCAN_PHOTO_BYTES;
