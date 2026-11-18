import { useId } from "react";

export type NaraMood = "wave" | "think" | "happy" | "search";

/**
 * Nara, maskot NutriLens: kaca pembesar yang suka membaca label.
 * Digambar penuh dalam SVG (tanpa file gambar) supaya tajam di semua ukuran dan bisa dianimasikan lewat CSS.
 * Kelas `nara-*` dipakai untuk animasi kedip, lambai dan melayang di brand.css; semuanya mati saat reduced motion.
 * Dekoratif secara default (aria-hidden). Beri `title` kalau gambarnya membawa arti.
 */
export function NaraMascot({
  mood = "wave",
  size = 160,
  title,
  className = "",
}: {
  mood?: NaraMood;
  size?: number;
  title?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const dots = `nara-dots-${uid}`;
  const glass = `nara-glass-${uid}`;
  const shine = `nara-shine-${uid}`;
  const lookX = mood === "search" ? 7 : mood === "think" ? -3 : 0;
  const lookY = mood === "think" ? -6 : 0;
  return (
    <svg
      className={`nara-mascot nara-${mood} ${className}`}
      viewBox="0 0 220 230"
      width={size}
      height={(size * 230) / 220}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <pattern
          id={dots}
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(20)"
        >
          <circle cx="4.5" cy="4.5" r="1.5" fill="#e3e46a" />
        </pattern>
        <radialGradient id={glass} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#fdfde6" />
          <stop offset="0.7" stopColor="#f6f7b9" />
          <stop offset="1" stopColor="#eceb8a" />
        </radialGradient>
        <linearGradient id={shine} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* bayangan lantai */}
      <ellipse
        className="nara-shadow"
        cx="104"
        cy="218"
        rx="62"
        ry="8"
        fill="#491d36"
        opacity="0.16"
      />

      <g className="nara-body">
        {/* gagang = "kaki" Nara, miring ke kanan bawah */}
        <g className="nara-handle">
          <path
            d="M150 150 L192 196"
            stroke="#491d36"
            strokeWidth="26"
            strokeLinecap="round"
          />
          <path
            d="M150 150 L192 196"
            stroke="#75334f"
            strokeWidth="16"
            strokeLinecap="round"
          />
          <path
            d="M163 164 L172 174"
            stroke="#eff28f"
            strokeWidth="16"
            strokeLinecap="butt"
          />
        </g>

        {/* tangan kiri (memegang kartu label kecil) */}
        <g className="nara-arm-left">
          <path
            d="M44 128 C26 136 20 150 24 162"
            stroke="#571838"
            strokeWidth="11"
            strokeLinecap="round"
            fill="none"
          />
          <g transform="rotate(-12 22 172)">
            <rect
              x="4"
              y="156"
              width="36"
              height="44"
              rx="5"
              fill="#fffefd"
              stroke="#491d36"
              strokeWidth="3"
            />
            <path
              d="M11 167h22M11 176h14"
              stroke="#c9b3c0"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <rect x="9" y="182" width="24" height="7" rx="2" fill="#eff28f" />
            <path
              d="M11 194h18"
              stroke="#c9b3c0"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </g>
          <circle cx="25" cy="164" r="8" fill="#571838" />
        </g>

        {/* tangan kanan: melambai / di dagu / mengepal senang */}
        <g className="nara-arm-right">
          {mood === "think" ? null : mood === "happy" ? (
            <>
              <path
                d="M164 98 C182 86 186 66 180 52"
                stroke="#571838"
                strokeWidth="11"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="180" cy="48" r="9" fill="#571838" />
            </>
          ) : (
            <g className="nara-wave-hand">
              <path
                d="M164 100 C184 92 192 74 188 58"
                stroke="#571838"
                strokeWidth="11"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="188" cy="54" r="9" fill="#571838" />
            </g>
          )}
        </g>

        {/* bingkai lensa */}
        <circle cx="100" cy="98" r="76" fill="#491d36" />
        <circle cx="100" cy="98" r="70" fill="#571838" />
        {/* kaca */}
        <circle cx="100" cy="98" r="58" fill={`url(#${glass})`} />
        <circle cx="100" cy="98" r="58" fill={`url(#${dots})`} opacity="0.55" />
        <circle
          cx="100"
          cy="98"
          r="58"
          fill="none"
          stroke="#3f1129"
          strokeWidth="3"
          opacity="0.25"
        />
        {/* kilau kaca */}
        <path
          d="M62 76 C68 58 84 46 102 44"
          stroke={`url(#${shine})`}
          strokeWidth="9"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="64" cy="90" r="4" fill="#fff" opacity="0.85" />
        {/* kilau bingkai */}
        <path
          d="M48 60 C58 44 74 32 92 28"
          stroke="#8e426a"
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />

        {/* wajah */}
        <g className="nara-face">
          {/* pipi */}
          <ellipse
            cx="68"
            cy="118"
            rx="11"
            ry="7"
            fill="#f08fb2"
            opacity="0.7"
          />
          <ellipse
            cx="132"
            cy="118"
            rx="11"
            ry="7"
            fill="#f08fb2"
            opacity="0.7"
          />
          {mood === "happy" ? (
            <g
              stroke="#2b0f1e"
              strokeWidth="6"
              strokeLinecap="round"
              fill="none"
            >
              <path d="M66 100 Q78 86 90 100" />
              <path d="M110 100 Q122 86 134 100" />
            </g>
          ) : (
            <g className="nara-eyes" transform={`translate(${lookX} ${lookY})`}>
              <ellipse cx="78" cy="98" rx="11" ry="14" fill="#2b0f1e" />
              <ellipse cx="122" cy="98" rx="11" ry="14" fill="#2b0f1e" />
              <circle cx="82" cy="92" r="4.5" fill="#fff" />
              <circle cx="126" cy="92" r="4.5" fill="#fff" />
              <circle cx="75" cy="104" r="2" fill="#fff" opacity="0.8" />
              <circle cx="119" cy="104" r="2" fill="#fff" opacity="0.8" />
            </g>
          )}
          {/* mulut */}
          {mood === "think" ? (
            <path
              d="M92 128 Q100 124 108 128"
              stroke="#2b0f1e"
              strokeWidth="5"
              strokeLinecap="round"
              fill="none"
            />
          ) : mood === "search" ? (
            <ellipse cx="100" cy="128" rx="6" ry="7" fill="#2b0f1e" />
          ) : (
            <>
              <path
                d="M86 122 Q100 140 114 122 Z"
                fill="#2b0f1e"
                stroke="#2b0f1e"
                strokeWidth="4"
                strokeLinejoin="round"
              />
              <path
                d="M93 131 Q100 136 107 131 Q100 128 93 131"
                fill="#f08fb2"
              />
            </>
          )}
        </g>
        {/* tangan di dagu (berpikir) digambar di atas wajah */}
        {mood === "think" && (
          <g className="nara-arm-chin">
            <path
              d="M168 118 C180 140 160 156 134 148"
              stroke="#571838"
              strokeWidth="11"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="128" cy="146" r="9" fill="#571838" />
          </g>
        )}
      </g>

      {/* aksen sesuai suasana */}
      {mood === "think" && (
        <g
          className="nara-thought"
          fill="#fffefd"
          stroke="#491d36"
          strokeWidth="3"
        >
          <circle cx="170" cy="28" r="5" />
          <circle cx="186" cy="14" r="8" />
          <g fill="#491d36" stroke="none">
            <circle cx="182" cy="14" r="1.8" />
            <circle cx="186" cy="14" r="1.8" />
            <circle cx="190" cy="14" r="1.8" />
          </g>
        </g>
      )}
      {(mood === "happy" || mood === "wave") && (
        <g
          className="nara-sparkles"
          fill="#eff28f"
          stroke="#491d36"
          strokeWidth="2.5"
          strokeLinejoin="round"
        >
          <path d="M28 40 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" />
          <path d="M200 120 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
        </g>
      )}
      {mood === "search" && (
        <g
          className="nara-search-lines"
          stroke="#491d36"
          strokeWidth="4"
          strokeLinecap="round"
        >
          <path d="M186 70 h18" />
          <path d="M190 86 h12" />
          <path d="M186 102 h18" />
        </g>
      )}
    </svg>
  );
}
