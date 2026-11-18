/**
 * Logo NutriLens: lensa yang membaca label. Di dalam kaca ada tiga baris label gizi,
 * baris tengah (gula) disorot citron. Gagangnya sedikit melengkung ke atas seperti tanda centang.
 * `currentColor` dipakai untuk bingkai, jadi logo ikut warna teks (putih di navigasi gelap, mulberry di latar terang).
 */
export function LensMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      className="lens-mark"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden
    >
      <circle cx="20" cy="20" r="15.5" fill="currentColor" opacity=".14" />
      <path
        d="M31.2 31.2 L36 36 Q38.4 38.6 41.6 36.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="20"
        cy="20"
        r="15.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
      />
      <path
        d="M12.5 14.5h11"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        opacity=".55"
      />
      <rect x="10.5" y="18" width="17" height="5" rx="2.5" fill="#eff28f" />
      <path
        d="M12.5 26.5h7"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        opacity=".55"
      />
    </svg>
  );
}
