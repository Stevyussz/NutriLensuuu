"use client";
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Camera, ClipboardList } from "lucide-react";
import { MAX_SCAN_PHOTOS } from "@/core/scan-photo-limits";
import { photoSelectionReducer } from "@/core/photo-selection";
import {
  cancelPreuploadedPhoto,
  preuploadScanPhoto,
} from "@/core/upload-scan-photos";
import { requestApi } from "@/core/browser-api";
import { presetOutputSchema, profileOutputSchema } from "@/core/api-schemas";
import { historyDetailSchema } from "@/core/history-schema";
import { analysisSchema } from "@/core/analysis-schema";
import { photoReviewSchema, type PhotoReview } from "@/core/ai/vision-contract";
import type { CatalogueProduct } from "@/core/db/catalogue";
import { productSchema } from "@/core/db/collections";
import { parseIngredients } from "@/core/ai/local-parser";
import { Button } from "../ui/button";
import { LiveCamera } from "./live-camera";
import { NaraThinking } from "./nara-thinking";
import { PhotoResult } from "./photo-result";
import { CatalogueSearch } from "./catalogue-search";
import { OcrReviewPanel } from "./ocr-review-panel";
import { LabelFields, type EditorSection } from "./label-fields";
import { AnalysisResult, type ResultDetail } from "./analysis-result";
import { PresetPanel } from "./preset-panel";
import {
  clearedOptionalFields,
  clearResultUrl,
  fillLabelForm,
  nutrientLabels,
  showResultInUrl,
} from "./label-form";

// Hash URL -> tab hasil yang dibuka. Biar link kayak /scanner#komposisi langsung ke tab itu.
const resultDetails = {
  "#hasil-ringkas": "overview",
  "#komposisi": "ingredients",
  "#sumber-gula": "sugar",
  "#pilihan-pengganti": "swaps",
} as const;
function detailFromHash(hash: string) {
  return resultDetails[hash as keyof typeof resultDetails];
}
export function ScannerConsole({ historyId }: { historyId?: string }) {
  const queryClient = useQueryClient();
  const history = useQuery({
    queryKey: ["history-detail", historyId],
    queryFn: () =>
      requestApi(
        `/api/history/${encodeURIComponent(historyId!)}`,
        historyDetailSchema,
      ),
    enabled: Boolean(historyId),
  });
  const profile = useQuery({
    queryKey: ["profile"],
    queryFn: () => requestApi("/api/profile", profileOutputSchema),
  });
  const [mode, setMode] = useState<"label" | "text" | "photo">("photo");
  const [workspace, setWorkspace] = useState<"entry" | "examples" | "result">(
    "entry",
  );
  const [detail, setDetail] = useState<ResultDetail>("overview");
  const [editorSection, setEditorSection] = useState<EditorSection>("identity");
  const [{ files: photos, error: photoError }, updatePhotos] = useReducer(
    photoSelectionReducer,
    { files: [], error: "" },
  );
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [cameraFullscreen, setCameraFullscreen] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoFailure = useRef<HTMLParagraphElement>(null);
  const selectedFiles = photos.map((file) => file.name);
  const [activeCase, setActiveCase] = useState("");
  const [formError, setFormError] = useState("");
  const [labelExpanded, setLabelExpanded] = useState(false);
  const [review, setReview] = useState<PhotoReview | null>(null);
  const [fastReview, setFastReview] = useState<PhotoReview | null>(null);
  const [catalogueDraft, setCatalogueDraft] = useState<CatalogueProduct | null>(
    null,
  );
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const submittedPhotos = useRef<File[]>([]);
  useEffect(
    () => () => photoPreviews.forEach((url) => URL.revokeObjectURL(url)),
    [photoPreviews],
  );
  const presets = useQuery({
    queryKey: ["presets"],
    queryFn: () => requestApi("/api/products/preset", presetOutputSchema),
  });
  const scan = useMutation({
    onSuccess: () => {
      setFastReview(null);
      queryClient.invalidateQueries({ queryKey: ["history"] });
      setWorkspace("result");
      setDetail("overview");
      showResultInUrl();
    },
    mutationFn: (body: object | FormData) =>
      requestApi("/api/scan", analysisSchema, {
        method: "POST",
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
  });
  const extraction = useMutation({
    mutationFn: async (body: FormData) => {
      const { preparePhotoRequest } = await import("@/core/upload-scan-photos");
      return requestApi("/api/extract", photoReviewSchema, {
        method: "POST",
        body: await preparePhotoRequest(body),
      });
    },
    onSuccess: (draft) => {
      const form = formRef.current;
      if (!form) return;
      // Hasil baca foto langsung diisiin ke form, jadi kalau user mau koreksi tinggal edit.
      fillLabelForm(form, draft, clearedOptionalFields);
      setPhotoPreviews(
        submittedPhotos.current.map((file) => URL.createObjectURL(file)),
      );
      setWorkspace("result");
      setFastReview(draft);
      setDetail("overview");
      queryClient.invalidateQueries({ queryKey: ["history"] });
      showResultInUrl();
      setEditorSection(draft.name ? "nutrition" : "identity");
      setReview(draft);
      setCatalogueDraft(null);
      setReviewConfirmed(false);
      setMode("label");
      setLabelExpanded(true);
      scan.reset();
    },
  });
  const busy = scan.isPending || extraction.isPending;
  useEffect(() => {
    if (!extraction.error || workspace !== "entry" || mode !== "photo") return;
    const frame = requestAnimationFrame(() => {
      photoFailure.current?.focus({ preventScroll: true });
      photoFailure.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [extraction.error, workspace, mode]);
  function addGalleryPhotos(input: HTMLInputElement) {
    const incoming = Array.from(input.files ?? []);
    input.value = "";
    updatePhotos({ type: "add", files: incoming });
    // Mulai kompresi & pre-upload di latar belakang agar saat klik Baca langsung jalan.
    for (const file of incoming) {
      if (file.size > 0 && file.size <= 5 * 1024 * 1024) {
        preuploadScanPhoto(file);
      }
    }
  }
  function chooseCatalogue(draft: CatalogueProduct) {
    const form = formRef.current;
    if (!form) return;
    fillLabelForm(form, draft, clearedOptionalFields);
    setEditorSection("nutrition");
    setCatalogueDraft(draft);
    setReview(null);
    setReviewConfirmed(false);
    setMode("label");
    setLabelExpanded(true);
    scan.reset();
    setFormError("");
    requestAnimationFrame(() =>
      form.querySelector<HTMLInputElement>('[name="price"]')?.focus(),
    );
  }
  function submitPhotosNow() {
    setFormError("");
    setActiveCase("");
    if (
      !photos.length ||
      photos.length > MAX_SCAN_PHOTOS ||
      photos.some((file) => !(file instanceof File) || !file.size)
    ) {
      setFormError("Pilih foto label terlebih dahulu.");
      return;
    }
    const body = new FormData();
    for (const file of photos) body.append("image", file);
    submittedPhotos.current = photos;
    extraction.mutate(body);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setActiveCase("");
    const form = new FormData(event.currentTarget);
    try {
      if (mode === "photo") {
        submitPhotosNow();
        return;
      }
      if (mode === "label") {
        const invalid = event.currentTarget.querySelector<
          HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
        >(
          "input:not(:disabled):invalid,textarea:not(:disabled):invalid,select:not(:disabled):invalid",
        );
        if (invalid) {
          const disclosure = invalid.closest("details");
          const section = invalid
            .closest("details")
            ?.getAttribute("data-editor");
          if (section === "identity" || section === "nutrition")
            setEditorSection(section);
          requestAnimationFrame(() => {
            if (disclosure) disclosure.open = true;
            invalid.focus();
            invalid.reportValidity();
          });
          return;
        }
      }
      if (mode === "label" && (review || catalogueDraft) && !reviewConfirmed)
        throw new Error(
          "Cocokkan hasil pembacaan dengan foto, lalu centang konfirmasi sebelum analisis.",
        );
      if (mode === "text") {
        scan.mutate({ text: String(form.get("text")) });
        return;
      }
      const product = productSchema.parse({
        barcode: `manual-${crypto.randomUUID()}`,
        name: String(form.get("name")),
        brand: String(form.get("brand")),
        category: form.get("category"),
        priceIdr: String(form.get("price") ?? "").trim()
          ? Number(form.get("price"))
          : null,
        servingSizeGrams: Number(form.get("serving")),
        flavorTags: String(form.get("tags"))
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        nutrition: Object.fromEntries(
          nutrientLabels.map(([key]) => [key, Number(form.get(key))]),
        ),
        novaGroup: 1,
        marketingClaims: String(form.get("claims"))
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean),
        orderedIngredients: parseIngredients(String(form.get("ingredients"))),
        source: {
          kind: "USER_INPUT",
          url: null,
          retrievedAt: new Date().toISOString(),
          note: "Disalin oleh pengguna dari label. Verifikasi kembali semua angka dan satuan.",
        },
        priceSource: "USER_INPUT",
        priceSourceUrl: null,
      });
      scan.mutate({ product });
    } catch (error) {
      setFormError(
        error instanceof Error && !("issues" in error)
          ? error.message
          : "Periksa kelengkapan label, batas angka dan satuan yang dimasukkan.",
      );
    }
  }
  const photoResult =
    fastReview ?? (!scan.data ? history.data?.photoResult : undefined);
  const result = fastReview ? undefined : (scan.data ?? history.data?.result);
  const summaryHealth = scan.data
    ? profile.data?.healthProfile
    : (history.data?.healthProfile ?? profile.data?.healthProfile);
  useEffect(() => {
    if (history.data) {
      setFastReview(null);
      setWorkspace("result");
      setDetail(detailFromHash(window.location.hash) ?? "overview");
    }
  }, [history.data]);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result && workspace === "result") resultHeading.current?.focus();
  }, [result, workspace]);
  function showEntry() {
    setWorkspace("entry");
    requestAnimationFrame(() =>
      document.getElementById("label-entry")?.focus(),
    );
  }
  function showExamples() {
    setWorkspace("examples");
    requestAnimationFrame(() =>
      document.getElementById("contoh-analisis")?.focus(),
    );
  }
  useEffect(() => {
    const change = () => {
      const hash = location.hash;
      const value = hash === "" ? "overview" : detailFromHash(hash);
      if (value) {
        setWorkspace("result");
        setDetail(value);
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return (
    <div
      className={`scanner-layout${result || photoResult ? " has-result" : ""}`}
    >
      <nav className="workspace-switch" aria-label="Ruang pemeriksaan">
        <button aria-pressed={workspace === "entry"} onClick={showEntry}>
          <Camera size={18} aria-hidden />
          Scan label
        </button>
        <button aria-pressed={workspace === "examples"} onClick={showExamples}>
          Contoh analisis
        </button>
        <button
          aria-pressed={workspace === "result"}
          disabled={!result && !photoResult}
          onClick={() => setWorkspace("result")}
        >
          Hasil{result && <span className="result-ready" />}
        </button>
      </nav>
      <section
        className="panel scanner-entry"
        id="label-entry"
        tabIndex={-1}
        hidden={workspace !== "entry"}
      >
        {mode !== "photo" && (
          <h2>
            {review && mode === "label"
              ? "Periksa hasil bacaan."
              : "Arahkan ke labelnya."}
          </h2>
        )}
        <ol className="scan-steps" aria-label="Tahapan pemeriksaan">
          <li aria-current={mode === "photo" ? "step" : undefined}>
            Foto label
          </li>
          <li aria-current={mode !== "photo" ? "step" : undefined}>
            Periksa bacaan
          </li>
          <li>Ringkasan</li>
        </ol>
        <div className="tab-switch" aria-label="Cara memasukkan label">
          {[
            {
              id: "photo" as const,
              label: "Foto kemasan",
              Icon: Camera,
              hint: "Fitur utama",
            },
            {
              id: "label" as const,
              label: "Label lengkap",
              Icon: ClipboardList,
              hint: "Isi atau koreksi",
            },
            {
              id: "text" as const,
              label: "Teks label",
              Icon: FileText,
              hint: "Tempel tulisan",
            },
          ].map(({ id, label, Icon, hint }) => (
            <Button
              key={id}
              variant="ghost"
              aria-pressed={mode === id}
              aria-label={label}
              disabled={busy}
              onClick={() => {
                setMode(id);
                if (id === "label") setLabelExpanded(true);
                setFormError("");
                extraction.reset();
                setActiveCase("");
              }}
            >
              <Icon size={18} aria-hidden />
              <span>
                <strong>{label}</strong>
                <small aria-hidden>{hint}</small>
              </span>
            </Button>
          ))}
        </div>
        {mode === "label" && !labelExpanded && (
          <div className="entry-start">
            <h3>Label pertama Anda menunggu</h3>
            <p className="muted">
              Salin komposisi dan gizi per sajian dari kemasan Anda.
            </p>
            <Button onClick={() => setLabelExpanded(true)}>
              Isi informasi kemasan
            </Button>
            <p className="muted text-sm mt-4 mb-0">
              Belum punya kemasan? Buka tab Contoh analisis.
            </p>
          </div>
        )}
        {review && mode === "label" && (
          <OcrReviewPanel review={review} photoPreviews={photoPreviews} />
        )}
        {catalogueDraft && mode === "label" && (
          <div className="notice mb-6">
            <p className="font-semibold">
              Cocokkan data katalog dengan kemasan Anda.
            </p>
            <p className="text-sm">
              {catalogueDraft.name}.{" "}
              {catalogueDraft.missingFields.length
                ? `${catalogueDraft.missingFields.length} bagian belum tersedia pada data sumber.`
                : "Komposisi dan gizi tersedia; pastikan varian dan ukuran sajiannya sama."}{" "}
              Harga per sajian boleh dikosongkan.
            </p>
            <a
              className="text-link"
              href={catalogueDraft.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Buka label sumber
            </a>
          </div>
        )}
        <form
          ref={formRef}
          onSubmit={submit}
          noValidate={mode === "label"}
          hidden={mode === "label" && !labelExpanded}
          aria-busy={busy}
          onChange={(event) => {
            if (
              event.target instanceof HTMLInputElement &&
              event.target.name === "ocr-confirmation"
            )
              return;
            setReviewConfirmed(false);
          }}
        >
          <LabelFields
            hidden={mode !== "label"}
            disabled={mode !== "label" || busy}
            section={editorSection}
            onSection={setEditorSection}
          />
          <fieldset hidden={mode !== "text"} disabled={mode !== "text" || busy}>
            <label className="field full">
              Salin nama, komposisi dan seluruh informasi gizi
              <textarea
                name="text"
                required
                minLength={20}
                maxLength={20000}
                rows={8}
              />
              <span className="muted">
                Teks label diproses pembaca AI yang terhubung. Mode lokal
                menerima format satu field per baris. Jangan sertakan data
                pribadi.
              </span>
            </label>
          </fieldset>
          <fieldset
            className="photo-entry"
            hidden={mode !== "photo"}
            disabled={mode !== "photo" || busy}
          >
            <div className="camera-workspace">
              <LiveCamera
                active={mode === "photo" && workspace === "entry" && !busy}
                files={photos}
                onCapture={(file) => {
                  updatePhotos({ type: "add", files: [file] });
                  preuploadScanPhoto(file);
                }}
                onRemove={(index) => {
                  const target = photos[index];
                  if (target) cancelPreuploadedPhoto(target);
                  updatePhotos({ type: "remove", index });
                  if (photoInput.current) photoInput.current.value = "";
                }}
                onGallery={() => {
                  setGalleryOpen(true);
                  photoInput.current?.click();
                }}
                onAnalyze={submitPhotosNow}
                onFullscreenChange={setCameraFullscreen}
              />
              <aside className="capture-guide" aria-label="Panduan foto label">
                <h3>Beberapa sisi, satu produk.</h3>
                <ol>
                  <li>
                    <strong>Komposisi</strong>
                    <p>Masukkan seluruh daftar bahan sesuai urutannya.</p>
                  </li>
                  <li>
                    <strong>Tabel gizi</strong>
                    <p>Sertakan angka, satuan, dan ukuran sajian.</p>
                  </li>
                </ol>
                <p className="capture-guide-note">
                  Tambahkan foto bagian depan, komposisi, tabel gizi, atau
                  detail yang terpotong. Anda bisa memeriksa hasil bacanya
                  sebelum dianalisis.
                </p>
              </aside>
            </div>
            <details
              className="gallery-picker"
              open={galleryOpen}
              onToggle={(event) => setGalleryOpen(event.currentTarget.open)}
            >
              <summary>Galeri & format foto</summary>
              <label className="field full photo-picker">
                Foto komposisi dan informasi gizi
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  name="image"
                  multiple
                  disabled={photos.length >= MAX_SCAN_PHOTOS}
                  onChange={(event) => addGalleryPhotos(event.currentTarget)}
                />
                {selectedFiles.length > 0 && (
                  <span className="selected-files">
                    {selectedFiles.length} foto dipilih ·{" "}
                    {selectedFiles.join(", ")}
                  </span>
                )}
                <span className="muted">
                  Pilih 1–{MAX_SCAN_PHOTOS} foto produk yang sama: bagian depan,
                  komposisi, dan gizi. JPEG, PNG, WEBP, maksimal 5 MB per foto.
                  Hasilnya diperiksa dahulu sebelum analisis.
                </span>
              </label>
            </details>
            {photoError && (
              <p role="alert" className="error-text">
                {photoError}
              </p>
            )}
          </fieldset>
          {mode === "text" && !presets.data?.aiAvailable && (
            <p className="notice mt-4">
              Pembaca AI belum terhubung. Gunakan Label lengkap, studi kasus,
              atau teks dengan baris Nama, Kategori, Harga, Sajian, Energi,
              Gula, Protein, Natrium, Lemak jenuh, Serat dan Komposisi. Pisahkan
              nama field dan nilainya dengan tanda titik dua.
            </p>
          )}
          {(review || catalogueDraft) && mode === "label" && (
            <label className="ocr-confirmation">
              <input
                name="ocr-confirmation"
                type="checkbox"
                required
                checked={reviewConfirmed}
                onChange={(event) => setReviewConfirmed(event.target.checked)}
              />
              Saya sudah mencocokkan angka, satuan, dan komposisi dengan kemasan
              atau foto.
            </label>
          )}
          <Button
            className={`mt-6 ${mode === "photo" && photos.length > 0 ? "camera-submit-ready" : ""}`}
            hidden={
              (mode === "photo" && photos.length === 0 && !busy) ||
              (mode === "photo" && cameraFullscreen)
            }
            type="submit"
            disabled={busy || (mode === "photo" && photos.length === 0)}
          >
            {extraction.isPending
              ? "Membaca foto…"
              : scan.isPending
                ? "Memeriksa komposisi…"
                : mode === "photo"
                  ? "Baca foto label"
                  : (review || catalogueDraft) && mode === "label"
                    ? "Analisis label yang sudah diperiksa"
                    : "Periksa label ini"}
          </Button>
          {extraction.isPending && <NaraThinking />}
          {scan.isPending && <NaraThinking task="analysis" />}
          {formError && (
            <p role="alert" className="error-text mt-3">
              {formError}
            </p>
          )}
        </form>
        <CatalogueSearch onChoose={chooseCatalogue} />
        {extraction.error && (
          <p
            ref={photoFailure}
            tabIndex={-1}
            className="error-text mt-4"
            role="alert"
          >
            {extraction.error.message}
          </p>
        )}
        {scan.error && (
          <p className="error-text mt-4 mb-0" role="alert">
            {scan.error.message}
          </p>
        )}
      </section>
      {historyId && history.isPending && (
        <p role="status">Memuat hasil tersimpan…</p>
      )}
      {history.error && (
        <div>
          <p role="alert" className="error-text">
            {history.error.message}
          </p>
          <Button onClick={() => history.refetch()}>Muat ulang riwayat</Button>
        </div>
      )}
      {photoResult && workspace === "result" && (
        <PhotoResult
          review={photoResult}
          health={summaryHealth}
          detail={detail}
          onDetail={setDetail}
          onUpdate={(draft) => {
            setFastReview(draft);
            setReview(draft);
            queryClient.invalidateQueries({ queryKey: ["history"] });
          }}
          onNew={() => {
            for (const file of photos) cancelPreuploadedPhoto(file);
            setWorkspace("entry");
            setMode("photo");
            updatePhotos({ type: "reset" });
            setPhotoPreviews([]);
            setReview(null);
            setFastReview(null);
            scan.reset();
            extraction.reset();
            clearResultUrl();
          }}
          onEdit={() => {
            // "Koreksi angka": isi form pake hasil foto, terus pindah ke tab Label lengkap.
            if (formRef.current) fillLabelForm(formRef.current, photoResult);
            setReview(photoResult);
            setMode("label");
            setLabelExpanded(true);
            showEntry();
          }}
          onUseCatalogue={(entry) => {
            chooseCatalogue(entry);
            showEntry();
          }}
        />
      )}
      {result && (
        <AnalysisResult
          result={result}
          hidden={workspace !== "result"}
          detail={detail}
          onDetail={setDetail}
          health={summaryHealth}
          restoredAt={!scan.data ? history.data?.createdAt : undefined}
          scanPending={scan.isPending}
          headingRef={resultHeading}
          onEntry={showEntry}
          onExamples={showExamples}
        />
      )}
      <PresetPanel
        hidden={workspace !== "examples"}
        presets={presets}
        activeCase={activeCase}
        busy={busy}
        scanPending={scan.isPending}
        scanError={scan.error}
        onChoose={(presetId) => {
          setActiveCase(presetId);
          setFormError("");
          scan.mutate({ presetId });
        }}
      />
    </div>
  );
}
