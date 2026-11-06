import type { UseQueryResult } from "@tanstack/react-query";
import type { z } from "zod";
import type { presetOutputSchema } from "@/core/api-schemas";
import { Button } from "../ui/button";

/**
 * Tab "Contoh analisis": daftar produk ilustratif buat nyobain app tanpa harus
 * punya kemasan. Datanya fiktif, bukan klaim soal merek beneran.
 */
export function PresetPanel({
  hidden,
  presets,
  activeCase,
  busy,
  scanPending,
  scanError,
  onChoose,
}: {
  hidden: boolean;
  presets: UseQueryResult<z.infer<typeof presetOutputSchema>>;
  activeCase: string;
  busy: boolean;
  scanPending: boolean;
  scanError: Error | null;
  onChoose: (presetId: string) => void;
}) {
  return (
    <aside
      className="panel sample-panel"
      id="contoh-analisis"
      tabIndex={-1}
      hidden={hidden}
    >
      {scanPending && (
        <p className="notice" role="status">
          Memeriksa contoh dan mencari pembanding…
        </p>
      )}
      {scanError && (
        <p className="error-text" role="alert">
          {scanError.message}
        </p>
      )}
      <h2>Coba contoh analisis</h2>
      <p className="muted text-sm">
        Pilih contoh untuk melihat cara kerja pemeriksaan. Resep dan gizi
        bersifat ilustratif, bukan klaim tentang merek riil.
      </p>
      {presets.isPending ? (
        <p role="status">Memuat studi kasus…</p>
      ) : presets.error ? (
        <div>
          <p role="alert" className="error-text">
            {presets.error.message}
          </p>
          <Button variant="secondary" onClick={() => presets.refetch()}>
            Muat ulang studi kasus
          </Button>
        </div>
      ) : !presets.data?.presets.length ? (
        <p className="muted">
          Contoh analisis belum tersedia. Anda tetap dapat memasukkan label
          sendiri.
        </p>
      ) : (
        <div className="preset-list">
          {presets.data.presets.map((p, i) => (
            <button
              key={p.id}
              className="preset-button"
              disabled={busy}
              aria-pressed={activeCase === p.id}
              onClick={() => onChoose(p.id)}
            >
              <span className="preset-number">0{i + 1}</span>
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
