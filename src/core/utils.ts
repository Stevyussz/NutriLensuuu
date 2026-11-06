import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
/** Gabungin className Tailwind; kalau ada class yang bentrok, yang belakangan menang. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
/** Format angka jadi rupiah (Rp12.500). Null jadi "Belum diisi". */
export const rupiah = (value: number | null) =>
  value === null
    ? "Belum diisi"
    : new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(value);
/** Format angka ala Indonesia (koma desimal), maksimal 1 angka di belakang koma. */
export const decimal = (value: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(value);
