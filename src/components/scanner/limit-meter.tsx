/**
 * Bilah kecil "berapa persen dari acuan harian profil" di bawah angka gula/natrium.
 * Cuma visual (aria-hidden): angkanya sudah ditulis sebagai teks di dekatnya.
 * Warnanya netral (mulberry), bukan merah/hijau, supaya tidak bertentangan dengan
 * kesimpulan di judul yang dihitung oleh aturan lain. Lewat 100% ditandai garis citron.
 */
export function LimitMeter({ percent }: { percent: number | null }) {
  if (percent === null || !Number.isFinite(percent)) return null;
  const fill = Math.max(2, Math.min(100, percent));
  return (
    <span
      className="limit-meter"
      data-over={percent > 100 || undefined}
      aria-hidden
    >
      <span style={{ width: `${fill}%` }} />
    </span>
  );
}
