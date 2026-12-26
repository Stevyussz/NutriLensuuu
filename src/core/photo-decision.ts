import type { PhotoReview } from "./ai/vision-contract";
import type { HealthProfile } from "./db/collections";
import { photoIngredientInsights } from "./photo-ingredients";
import { allergyConflict } from "./food-allergy-match";
import { decimal } from "./utils";
export type NutritionHighlight = {
  label: string;
  detail: string;
  tone: "warn" | "good" | "info";
};

export type MacroCard = {
  key: "caloriesKcal" | "proteinGrams" | "saturatedFatGrams" | "fiberGrams";
  label: string;
  valueText: string;
  refText: string | null;
};

export type VerdictBanner = {
  level: "danger" | "caution" | "good" | "info";
  badge: string;
  summary: string;
};

/** Nyusun ringkasan hasil foto: judul, saran, angka per kemasan, dan profil 6 gizi lengkap. */
export function photoDecision(review: PhotoReview, health?: HealthProfile) {
  const n = review.nutrition;
  const count = review.servingsPerContainer;
  const hasNutrition = Object.values(n).some((v) => v !== null);
  const packageSugar =
    n.sugarGrams === null || count === null ? null : n.sugarGrams * count;
  const packageSodium =
    n.sodiumMg === null || count === null ? null : n.sodiumMg * count;
  const displaySugar = packageSugar ?? n.sugarGrams;
  const displaySodium = packageSodium ?? n.sodiumMg;
  const amountBasis = count === null ? "sajian" : "kemasan";
  // Persen dari batas profil tetap dihitung buat detail, tapi bukan dasar judul hasilnya.
  const sugarPercent =
    n.sugarGrams === null || !health
      ? null
      : Math.round((n.sugarGrams / health.dailySugarLimitGrams) * 100);
  const sodiumPercent =
    n.sodiumMg === null || !health
      ? null
      : Math.round((n.sodiumMg / health.dailySodiumLimitMg) * 100);
  const ingredients = review.ingredientsText.toLowerCase();
  const allergyMatches = (health?.allergies ?? []).filter((a) =>
    allergyConflict(ingredients, [a]),
  );
  const needsVision = review.engine === "LOCAL_OCR" && !review.userCorrected;
  const sugarConflict =
    n.sugarGrams === null &&
    (review.visionReview?.differences.some((d) => d.field === "sugarGrams") ||
      review.issues.some(
        (i) =>
          i.startsWith("Gula:") && /dua pembaca|visual ulang berbeda/.test(i),
      ));
  const drink =
    review.category === "MINUMAN_KEMASAN" ||
    /kopi|coffee|minuman|teh/.test(review.name.toLowerCase());
  const coffee = /kopi|coffee/.test(review.name.toLowerCase());
  const servingUnit = review.evidence.servingText
    ?.match(/(ml|gram|g)\s*$/i)?.[1]
    .toLowerCase()
    .replace("gram", "g");
  const packageSize =
    count !== null && review.servingSizeGrams !== null && servingUnit
      ? review.servingSizeGrams * count
      : null;
  const halfSize =
    packageSize !== null ? ` (${decimal(packageSize / 2)} ${servingUnit})` : "";
  const comparisonSize =
    packageSize !== null
      ? ` pada ukuran ${decimal(packageSize)} ${servingUnit} yang sama`
      : " pada ukuran kemasan yang sama";
  const title = needsVision
    ? "Bacaan ini perlu dipindai dengan vision."
    : allergyMatches.length
      ? "Ada bahan yang cocok dengan alergi Anda."
      : sugarConflict
        ? "Angka gula berbeda saat dibaca ulang."
        : displaySugar === null
          ? "Gula belum terkonfirmasi dari foto."
          : count === null
            ? `${decimal(displaySugar)} g gula per sajian.`
            : `Kalau dihabiskan: ${decimal(displaySugar)} g gula.`;
  const action = needsVision
    ? "Hasil ini berasal dari OCR lokal lama. Scan ulang kemasan agar Nara membaca fotonya langsung; angka lama belum menjadi dasar saran pembelian."
    : allergyMatches.length
      ? `Bahan yang cocok: ${allergyMatches.join(", ")}. Hindari produk ini jika bahan tersebut memang pemicu alergi Anda, lalu periksa peringatan pada kemasan.`
      : sugarConflict
        ? "Dua pembacaan visual memberi angka berbeda. Nara belum memilih salah satunya. Lihat rincian bacaan atau foto ulang baris gula."
        : displaySugar === null
          ? hasNutrition
            ? "Vision belum memastikan baris gula. Angka lain yang terbaca tetap tersedia; foto ulang bagian tabel gizi tanpa mengisi semua kolom."
            : "Nara belum bisa membaca tabel gizi dari foto ini. Ambil foto bagian Informasi Nilai Gizi pada kemasan; tidak perlu mengisi formulir gizi."
          : displaySugar === 0
            ? `Label menulis 0 g gula per ${amountBasis}. Ini belum menjelaskan pemanis, alergen, atau seluruh kualitas gizinya.`
            : drink
              ? coffee
                ? packageSugar === null
                  ? "Jumlah sajian per kemasan belum diketahui, jadi total gula jika dihabiskan belum dapat dihitung. Cek baris jumlah sajian sebelum membandingkan seluruh kemasan."
                  : `Setengah kemasan${halfSize} memberi ${decimal(packageSugar / 2)} g gula. Untuk satu kemasan dengan gula lebih sedikit, cari kopi di bawah ${decimal(displaySugar)} g${comparisonSize}.`
                : `Jika tujuan Anda sekadar melepas haus, air putih tidak menambah gula. ${packageSugar === null ? "Jumlah sajian per kemasan belum terbaca, jadi total gulanya belum bisa dihitung." : `Jika memilih minuman ini, setengah kemasan${halfSize} memberi ${decimal(packageSugar / 2)} g gula.`}`
              : packageSugar === null
                ? "Jumlah sajian dalam satu kemasan belum diketahui. Gunakan ukuran sajian yang tertulis sebelum memutuskan berapa banyak yang dimakan."
                : `Satu kemasan berisi ${decimal(count!)} sajian. Separuh kemasan memberi ${decimal(packageSugar / 2)} g gula; jumlah yang dimakan menentukan totalnya.`;
  // Patokan WHO: 50 g gula kira-kira 12 sendok teh rata. Cuma buat bayangin beratnya, bukan takaran gula tambahan.
  const spoons = displaySugar === null ? null : (displaySugar * 12) / 50;
  const teaspoonsLabel =
    needsVision || displaySugar === null
      ? null
      : displaySugar === 0
        ? "0 sendok teh"
        : spoons! < 1
          ? "< 1 sendok teh"
          : `≈ ${decimal(Math.round(spoons! * 2) / 2)} sendok teh`;
  const displaySugarPercent =
    displaySugar === null || !health
      ? null
      : Math.round((displaySugar / health.dailySugarLimitGrams) * 100);
  const displaySodiumPercent =
    displaySodium === null || !health
      ? null
      : Math.round((displaySodium / health.dailySodiumLimitMg) * 100);
  // 1 g garam dapur ≈ 400 mg natrium (konversi WHO/BPOM agar orang awam lebih mudah membayangkan natrium).
  const saltGramsLabel =
    needsVision || displaySodium === null
      ? null
      : displaySodium === 0
        ? "0 g garam"
        : `≈ ${decimal(Math.round((displaySodium / 400) * 10) / 10)} g garam`;
  const meaning =
    needsVision || displaySugar === null
      ? null
      : displaySugar === 0
        ? "Nol adalah angka yang tercantum pada label, bukan jaminan produk sehat."
        : spoons! < 1
          ? "Berat gulanya kurang dari satu sendok teh."
          : `Berat gulanya kira-kira ${Math.floor(spoons!) === Math.ceil(spoons!) ? decimal(spoons!) : `${Math.floor(spoons!)}–${Math.ceil(spoons!)}`} sendok teh. Label belum memisahkan gula alami dan tambahan.`;
  const portionNote =
    count === null
      ? "Jumlah sajian per kemasan belum diketahui."
      : `${decimal(count)} sajian dalam satu kemasan${review.evidence.servingText ? ` · ${review.evidence.servingText} per sajian` : ""}.`;
  const ingredientInsights = photoIngredientInsights(review);
  const factor = count ?? 1;
  const quickFacts: string[] = [];
  if (n.caloriesKcal !== null)
    quickFacts.push(`${decimal(n.caloriesKcal * factor)} kkal`);
  if (n.proteinGrams !== null)
    quickFacts.push(`${decimal(n.proteinGrams * factor)} g protein`);
  if (n.saturatedFatGrams !== null)
    quickFacts.push(`${decimal(n.saturatedFatGrams * factor)} g lemak jenuh`);
  if (n.fiberGrams !== null)
    quickFacts.push(`${decimal(n.fiberGrams * factor)} g serat`);
  if (ingredientInsights.compositionMetrics) {
    const nova = ingredientInsights.compositionMetrics.novaGroup;
    quickFacts.push(
      nova === 4
        ? "NOVA 4 · Ultra-proses"
        : nova === 3
          ? "NOVA 3 · Olahan"
          : nova === 2
            ? "NOVA 2 · Bahan kuliner"
            : "NOVA 1 · Minimal olahan",
    );
  }

  // Grid 4 gizi makro pelengkap di luar Gula & Natrium agar profil 6 gizi langsung terlihat tanpa buka lipatan.
  const scaled = (v: number | null) =>
    v === null ? null : Math.round(v * factor * 100) / 100;
  const calVal = scaled(n.caloriesKcal);
  const proVal = scaled(n.proteinGrams);
  const satVal = scaled(n.saturatedFatGrams);
  const fibVal = scaled(n.fiberGrams);
  const macroCards: MacroCard[] = [
    {
      key: "caloriesKcal",
      label: "Energi",
      valueText: calVal === null ? "—" : `${decimal(calVal)} kkal`,
      refText:
        calVal === null
          ? "Tidak tercantum"
          : `${Math.round((calVal / 2000) * 100)}% AKG 2.000 kkal`,
    },
    {
      key: "proteinGrams",
      label: "Protein",
      valueText: proVal === null ? "—" : `${decimal(proVal)} g`,
      refText:
        proVal === null
          ? "Tidak tercantum"
          : `${Math.round((proVal / 60) * 100)}% AKG 60 g`,
    },
    {
      key: "saturatedFatGrams",
      label: "Lemak jenuh",
      valueText: satVal === null ? "—" : `${decimal(satVal)} g`,
      refText:
        satVal === null
          ? "Tidak tercantum"
          : `${Math.round((satVal / 20) * 100)}% batas 20 g`,
    },
    {
      key: "fiberGrams",
      label: "Serat",
      valueText: fibVal === null ? "—" : `${decimal(fibVal)} g`,
      refText:
        fibVal === null
          ? "Tidak tercantum"
          : `${Math.round((fibVal / 30) * 100)}% AKG 30 g`,
    },
  ];

  // Sorotan gizi multi-dimensi (bukan cuma gula!): natrium/garam, lemak jenuh, protein, serat, kalori, & kondisi profil.
  const nutritionHighlights: NutritionHighlight[] = [];
  if (!needsVision) {
    const conds = health?.conditions ?? [];
    if (displaySodium !== null && displaySodium >= 400) {
      const pct = Math.round(
        (displaySodium / (health?.dailySodiumLimitMg ?? 2000)) * 100,
      );
      nutritionHighlights.push({
        label:
          displaySodium >= 700 ? "Natrium tinggi" : "Natrium perlu dicermati",
        detail: `${decimal(displaySodium)} mg per ${amountBasis} (${pct}% acuan harian${conds.includes("HIPERTENSI") ? " · perhatian khusus profil Hipertensi Anda" : ""}).`,
        tone: "warn",
      });
    }
    if (satVal !== null && satVal >= 4) {
      const pct = Math.round((satVal / 20) * 100);
      nutritionHighlights.push({
        label: satVal >= 6 ? "Lemak jenuh tinggi" : "Lemak jenuh cukup tinggi",
        detail: `${decimal(satVal)} g per ${amountBasis} (${pct}% dari batas 20 g/hari WHO).`,
        tone: "warn",
      });
    }
    if (calVal !== null && calVal >= 300) {
      nutritionHighlights.push({
        label: "Padat energi",
        detail: `${decimal(calVal)} kkal per ${amountBasis} (${Math.round((calVal / 2000) * 100)}% dari acuan 2.000 kkal/hari).`,
        tone: "info",
      });
    }
    if (proVal !== null && proVal >= 6) {
      nutritionHighlights.push({
        label: "Sumber protein",
        detail: `Menyumbang ${decimal(proVal)} g protein per ${amountBasis} (${Math.round((proVal / 60) * 100)}% AKG 60 g).`,
        tone: "good",
      });
    }
    if (fibVal !== null && fibVal >= 3) {
      nutritionHighlights.push({
        label: "Sumber serat",
        detail: `Mengandung ${decimal(fibVal)} g serat per ${amountBasis} (${Math.round((fibVal / 30) * 100)}% AKG 30 g).`,
        tone: "good",
      });
    }
    if (
      conds.includes("GERD") &&
      (coffee ||
        /kafein|caffeine|cabai|pedas|asam sitrat|citric acid|karbonasi|soda|cokelat|cocoa/i.test(
          `${review.name} ${review.ingredientsText}`,
        ))
    ) {
      nutritionHighlights.push({
        label: "Perhatian profil GERD",
        detail:
          "Produk mengandung pemicu umum asam lambung (kopi/kafein, cokelat, asam, atau karbonasi). Sesuaikan dengan toleransi lambung Anda.",
        tone: "warn",
      });
    }
    if (
      conds.includes("DIABETES") &&
      displaySugar !== null &&
      displaySugar >= 10
    ) {
      nutritionHighlights.push({
        label: "Perhatian profil Diabetes",
        detail: `${decimal(displaySugar)} g gula per ${amountBasis} (${teaspoonsLabel}) — pertimbangkan porsi lebih kecil atau pilihan tanpa gula tambahan.`,
        tone: "warn",
      });
    }
  }

  const otherNutrition = [
    n.saturatedFatGrams === null
      ? null
      : `${decimal(n.saturatedFatGrams * factor)} g lemak jenuh`,
    n.caloriesKcal === null
      ? null
      : `${decimal(n.caloriesKcal * factor)} kkal`,
  ].filter(Boolean);
  const takeaway =
    displaySugar === null || needsVision
      ? null
      : `Kalau ingin mengurangi gula, ${
          displaySugar === 0
            ? "cek juga pemanis dan komposisinya sebelum memilih."
            : coffee
              ? "kopi tanpa gula tambahan bisa jadi pilihan. Rasa kopi atau susu tidak berarti minumannya rendah gula."
              : drink
                ? "air putih bisa jadi pilihan untuk haus; minuman ini tetap menyumbang gula meskipun rasanya tidak terlalu manis."
                : "lihat porsi yang benar-benar dimakan, bukan hanya ukuran sajian kecil pada tabel."
        } ${otherNutrition.length ? `Per ${amountBasis} juga ada ${otherNutrition.join(" dan ")}. Gula bukan satu-satunya hal yang perlu dilihat.` : ""}`;
  // Ringkasan keputusan 2 detik untuk orang awam (100% deterministik, berbasis batas harian & alergi — bukan diagnosis medis).
  const sugarLimit = health?.dailySugarLimitGrams ?? 50;
  const sodiumLimit = health?.dailySodiumLimitMg ?? 2000;
  const sugarShare =
    displaySugar === null ? null : Math.round((displaySugar / sugarLimit) * 100);
  const sodiumShare =
    displaySodium === null
      ? null
      : Math.round((displaySodium / sodiumLimit) * 100);
  const splittingDetected = Boolean(
    ingredientInsights.compositionMetrics?.splitting.isSugarSplittingDetected,
  );
  let verdictBanner: VerdictBanner;
  if (needsVision || (!hasNutrition && !allergyMatches.length)) {
    verdictBanner = {
      level: "info",
      badge: "Perlu foto tabel gizi",
      summary:
        "Arahkan kamera ke bagian Informasi Nilai Gizi supaya NutriLens bisa memberi keputusan cepat.",
    };
  } else if (allergyMatches.length > 0) {
    verdictBanner = {
      level: "danger",
      badge: "Pemicu alergi terdeteksi",
      summary: `Ada bahan cocok dengan alergi di profilmu (${allergyMatches.join(", ")}). Cek peringatan alergen sebelum membeli.`,
    };
  } else if (
    (sugarShare !== null && sugarShare >= 30) ||
    (sodiumShare !== null && sodiumShare >= 35) ||
    (satVal !== null && satVal >= 6)
  ) {
    const reasons: string[] = [];
    if (sugarShare !== null && sugarShare >= 30)
      reasons.push(`gula tinggi (${sugarShare}% batas harian${teaspoonsLabel ? `, ${teaspoonsLabel}` : ""})`);
    if (sodiumShare !== null && sodiumShare >= 35)
      reasons.push(`natrium tinggi (${sodiumShare}% batas harian)`);
    if (satVal !== null && satVal >= 6)
      reasons.push(`lemak jenuh tinggi (${decimal(satVal)} g)`);
    verdictBanner = {
      level: "danger",
      badge: "Sebaiknya batasi porsi",
      summary: `Dalam 1 ${amountBasis} terdapat ${reasons.join(" dan ")}. Bagi porsi atau cek alternatif lebih ringan di bawah.`,
    };
  } else if (
    (sugarShare !== null && sugarShare >= 15) ||
    (sodiumShare !== null && sodiumShare >= 20) ||
    (satVal !== null && satVal >= 4) ||
    splittingDetected
  ) {
    const reasons: string[] = [];
    if (sugarShare !== null && sugarShare >= 15)
      reasons.push(`${sugarShare}% jatah gula harianmu${teaspoonsLabel ? ` (${teaspoonsLabel})` : ""}`);
    if (sodiumShare !== null && sodiumShare >= 20)
      reasons.push(`${sodiumShare}% jatah natrium harian`);
    if (satVal !== null && satVal >= 4)
      reasons.push(`${decimal(satVal)} g lemak jenuh`);
    if (splittingDetected) reasons.push("pola gula dipecah di beberapa nama");
    verdictBanner = {
      level: "caution",
      badge: "Cermati porsi",
      summary: `1 ${amountBasis} ini sudah mengambil ${reasons.join(", ")}. Nikmati sesekali atau bandingkan alternatif lebih ringan.`,
    };
  } else if (displaySugar !== null || displaySodium !== null) {
    verdictBanner = {
      level: "good",
      badge: "Relatif ringan",
      summary: `Kandungan gula, garam, dan lemak jenuh per ${amountBasis} tergolong ringan. Tetap cek porsi dan komposisi lengkapnya.`,
    };
  } else {
    verdictBanner = {
      level: "info",
      badge: "Data gizi belum lengkap",
      summary:
        "Sebagian angka gizi belum terbaca dari foto. Foto ulang tabel gizi untuk ringkasan lengkap.",
    };
  }

  return {
    ingredientInsights,
    takeaway,
    title,
    action,
    meaning,
    teaspoonsLabel,
    saltGramsLabel,
    verdictBanner,
    portionNote,
    quickFacts,
    macroCards,
    nutritionHighlights,
    sugarPercent,
    sodiumPercent,
    displaySugarPercent,
    displaySodiumPercent,
    allergyMatches,
    sugarConflict,
    needsVision,
    hasNutrition,
    packageSugar,
    packageSodium,
    displaySugar,
    displaySodium,
    amountBasis,
  };
}
/** Nama yang ditampilin: merek + nama produk (merek ga diulang kalau udah ada di nama), fallback "Label dari foto Anda". */
export function photoDisplayName(review: PhotoReview) {
  const name = review.name.trim(),
    brand = review.brand.trim();
  return name
    ? brand && !name.toLowerCase().includes(brand.toLowerCase())
      ? `${brand} ${name}`
      : name
    : brand || "Label dari foto Anda";
}
