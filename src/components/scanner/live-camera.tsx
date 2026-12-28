"use client";
import {
  MAX_SCAN_PHOTOS,
  MAX_SCAN_PHOTO_BYTES,
} from "@/core/scan-photo-limits";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  Check,
  Flashlight,
  ImagePlus,
  ScanLine,
  SwitchCamera,
  X,
} from "lucide-react";
import { checkCanvasBlur } from "@/core/image-sharpness";
import { Button } from "../ui/button";
import { PhotoInspector } from "./photo-inspector";

type CaptureStep = {
  id: string;
  shortLabel: string;
  title: string;
  instruction: string;
  frame: "portrait" | "wide";
};

const CAPTURE_STEPS: CaptureStep[] = [
  {
    id: "front",
    shortLabel: "1. Depan",
    title: "Depan kemasan",
    instruction: "Arahkan ke merek & nama produk di bagian depan kemasan.",
    frame: "portrait",
  },
  {
    id: "nutrition",
    shortLabel: "2. Tabel gizi",
    title: "Tabel informasi gizi",
    instruction:
      "Jarak ideal 15–20 cm (jangan terlalu dekat) agar angka gula, natrium & sajian tajam.",
    frame: "portrait",
  },
  {
    id: "ingredients",
    shortLabel: "3. Komposisi",
    title: "Daftar komposisi",
    instruction:
      "Jarak ideal 15–20 cm dan hindari pantulan cahaya agar urutan bahan terbaca jelas.",
    frame: "wide",
  },
  {
    id: "extra",
    shortLabel: "4+. Sisi lain",
    title: "Sisi tambahan (opsional)",
    instruction: "Tambahkan sudut lain jika ada teks melingkar atau terpotong.",
    frame: "portrait",
  },
];

type Props = {
  active: boolean;
  files: File[];
  onCapture: (file: File) => void;
  onRemove: (index: number) => void;
  onGallery: () => void;
  onAnalyze?: () => void;
  onFullscreenChange?: (open: boolean) => void;
};
/**
 * Kamera langsung terpandu (fullscreen fokus foto di halaman /scanner, tanpa pindah route).
 * Orientasi otomatis mengikuti layar (portrait di HP, landscape di desktop) dan
 * kamera dimatikan otomatis saat pindah tab, ditutup, atau foto mulai diproses.
 */
export function LiveCamera({
  active,
  files,
  onCapture,
  onRemove,
  onGallery,
  onAnalyze,
  onFullscreenChange,
}: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // Nomor "tiket" tiap kali kamera dinyalain. Kalau user keburu matiin/ganti kamera
  // sebelum izin kamera beres, hasil request lama dibuang (ngecek tiketnya udah beda).
  const ticket = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [state, setState] = useState<"idle" | "requesting" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState("");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [capturing, setCapturing] = useState(false);
  const [flash, setFlash] = useState(false);
  const [blurWarning, setBlurWarning] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualStep, setManualStep] = useState<number | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const shutter = useRef<HTMLButtonElement>(null);

  const isFullscreen = state === "ready";
  const autoStep = Math.min(files.length, CAPTURE_STEPS.length - 1);
  const stepIndex = manualStep ?? autoStep;
  const currentStep = CAPTURE_STEPS[stepIndex] ?? CAPTURE_STEPS[0];

  useEffect(() => {
    onFullscreenChange?.(isFullscreen);
    if (!isFullscreen) return;
    // Saat berpindah ke portal document.body, pasang ulang stream ke elemen <video> yang baru.
    if (video.current && stream.current && video.current.srcObject !== stream.current) {
      video.current.srcObject = stream.current;
      void video.current.play().catch(() => {});
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    shutter.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen, onFullscreenChange]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  const stop = useCallback(() => {
    ticket.current++;
    stream.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setState("idle");
    setManualStep(null);
    setBlurWarning(false);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  useEffect(() => {
    if (!active) stop();
    return stop;
  }, [active, stop]);

  useEffect(() => {
    const visibility = () => {
      if (document.hidden) stop();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isFullscreen) stop();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [stop, isFullscreen]);

  async function start(direction = facing) {
    stop();
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setState("error");
      setError(
        "Kamera memerlukan HTTPS atau localhost. Anda tetap bisa memilih foto dari galeri.",
      );
      return;
    }
    const current = ++ticket.current;
    setState("requesting");
    try {
      // Minta resolusi sensor 4:3 alami tanpa memaksa rasio 9:16 sempit agar kamera HP tidak auto-crop / terlalu zoom.
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: direction },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
      });
      if (current !== ticket.current || !activeRef.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      // Jika kamera HP mendukung kontrol zoom/fokus/senter, reset zoom ke 1x, nyalakan autofokus kontinu, dan deteksi torch.
      const [track] = media.getVideoTracks();
      if (track && typeof track.getCapabilities === "function") {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          zoom?: { min?: number };
          focusMode?: string[];
          torch?: boolean;
        };
        setTorchSupported(Boolean(caps.torch));
        const advanced: Record<string, unknown> = {};
        if (typeof caps.zoom?.min === "number") advanced.zoom = caps.zoom.min;
        if (
          Array.isArray(caps.focusMode) &&
          caps.focusMode.includes("continuous")
        ) {
          advanced.focusMode = "continuous";
        }
        if (Object.keys(advanced).length > 0) {
          void track
            .applyConstraints({
              advanced: [advanced as MediaTrackConstraintSet],
            })
            .catch(() => {});
        }
      }
      stream.current = media;
      setFacing(direction);
      if (video.current) {
        video.current.srcObject = media;
        await video.current.play();
      }
      if (current !== ticket.current) return;
      setState("ready");
      media.getVideoTracks().forEach((track) => {
        track.onended = () => {
          stop();
          setError("Kamera terhenti. Nyalakan kembali untuk melanjutkan.");
        };
      });
    } catch (reason) {
      if (current !== ticket.current) return;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      if (video.current) video.current.srcObject = null;
      setState("error");
      const name = reason instanceof DOMException ? reason.name : "";
      setError(
        name === "NotAllowedError"
          ? "Kamera belum diizinkan. Izinkan di pengaturan browser, lalu coba lagi; atau gunakan galeri."
          : name === "NotFoundError"
            ? "Kamera tidak ditemukan pada perangkat ini. Gunakan foto dari galeri."
            : "Kamera belum bisa dibuka. Tutup aplikasi lain yang memakai kamera, lalu coba lagi.",
      );
    }
  }

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  }

  async function capture() {
    const element = video.current;
    if (
      !element ||
      !element.videoWidth ||
      state !== "ready" ||
      files.length >= MAX_SCAN_PHOTOS ||
      capturing
    )
      return;
    setCapturing(true);
    setError("");
    const current = ticket.current;
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(
        1,
        2400 / Math.max(element.videoWidth, element.videoHeight),
      );
      canvas.width = Math.round(element.videoWidth * scale);
      canvas.height = Math.round(element.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) throw Error("Canvas unavailable");
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(Error("Capture failed"))),
          "image/jpeg",
          0.9,
        ),
      );
      if (!activeRef.current || current !== ticket.current) return;
      if (blob.size > MAX_SCAN_PHOTO_BYTES) throw Error("Image too large");
      // Cek ketajaman secara instan (<10 ms) untuk memberi peringatan ramah bila foto buram (terlalu dekat).
      const sharpness = checkCanvasBlur(canvas);
      setBlurWarning(sharpness.blurry);
      setFlash(true);
      window.setTimeout(() => setFlash(false), 180);
      setManualStep(null);
      onCapture(
        new File([blob], `label-${currentStep.id}-${Date.now()}.jpg`, {
          type: "image/jpeg",
        }),
      );
    } catch {
      setError(
        "Foto belum berhasil diambil. Coba sekali lagi atau gunakan galeri.",
      );
    } finally {
      setCapturing(false);
    }
  }

  const selectionSummary = files.length > 0 && (
    <div
      className="camera-selection-summary"
      role="status"
      aria-label="Pilihan foto"
    >
      <strong>
        {files.length} dari {MAX_SCAN_PHOTOS} foto dipilih
      </strong>
      <p>
        {files.length >= MAX_SCAN_PHOTOS
          ? "Batas tercapai. Buang foto yang ingin diganti."
          : "Bisa dibaca sekarang. Tambahkan sisi lain jika perlu."}
      </p>
    </div>
  );

  const thumbnailStrip = previews.length > 0 && (
    <div className="camera-selections" aria-label="Foto yang akan dibaca">
      {previews.map((url, index) => (
        <div key={url}>
          <PhotoInspector
            url={url}
            index={index}
            alt={`Foto pilihan ${index + 1}`}
            onInspect={stop}
          />
          <button
            type="button"
            className="camera-remove"
            aria-label={`Buang foto ${index + 1}`}
            disabled={!active}
            onClick={() => onRemove(index)}
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );

  const galleryLabel = files.length
    ? "Tambahkan foto dari galeri"
    : "Pilih foto dari galeri";
  const galleryButton = (
    <Button
      variant="ghost"
      className="camera-gallery"
      aria-label={galleryLabel}
      onClick={() => {
        if (isFullscreen) stop();
        onGallery();
      }}
      disabled={!active || files.length >= MAX_SCAN_PHOTOS}
    >
      <ImagePlus size={18} aria-hidden />
      <span>{isFullscreen ? "Galeri" : galleryLabel}</span>
    </Button>
  );

  const cameraNode = (
    <div
      className={`live-camera${isFullscreen ? " camera-fullscreen" : ""}`}
      role={isFullscreen ? "dialog" : undefined}
      aria-modal={isFullscreen ? true : undefined}
      aria-label={isFullscreen ? "Kamera fokus scan label" : undefined}
    >
      <div className={`camera-viewport camera-state-${state}`}>
        <video
          ref={video}
          muted
          playsInline
          autoPlay
          aria-label="Pratinjau kamera langsung"
          hidden={state !== "ready"}
          className={facing === "user" ? "camera-mirrored" : ""}
        />
        {flash && <div className="camera-flash" aria-hidden />}
        {state === "ready" ? (
          <>
            <div className="camera-fs-header">
              <div className="camera-live">
                <span />
                {currentStep.title} · {files.length}/{MAX_SCAN_PHOTOS}
              </div>
              <div className="camera-toolbar">
                {torchSupported && (
                  <button
                    type="button"
                    className={`camera-icon-btn${torchOn ? " is-active" : ""}`}
                    aria-label={torchOn ? "Matikan senter" : "Nyalakan senter"}
                    aria-pressed={torchOn}
                    onClick={toggleTorch}
                  >
                    <Flashlight size={20} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  className="camera-icon-btn"
                  aria-label="Ganti kamera"
                  onClick={() =>
                    start(facing === "environment" ? "user" : "environment")
                  }
                >
                  <SwitchCamera size={20} aria-hidden />
                </button>
                <button
                  type="button"
                  className="camera-icon-btn"
                  aria-label="Matikan kamera"
                  onClick={stop}
                >
                  <X size={20} aria-hidden />
                </button>
              </div>
            </div>
            <div className="camera-step-pills" role="tablist" aria-label="Tahap foto kemasan">
              {CAPTURE_STEPS.map((step, idx) => {
                const done = idx < files.length && idx < 3;
                const current = idx === stepIndex;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={current}
                    className={`camera-step-pill${current ? " is-active" : ""}${done ? " is-done" : ""}`}
                    onClick={() => setManualStep(idx)}
                  >
                    {done && <Check size={12} aria-hidden />}
                    {step.shortLabel}
                  </button>
                );
              })}
            </div>
            <div
              className={`camera-guide camera-guide-${currentStep.frame}`}
              aria-hidden
            />
            <p className="camera-guidance">{currentStep.instruction}</p>
          </>
        ) : (
          <div className="camera-idle">
            <ScanLine size={42} strokeWidth={1.2} aria-hidden />
            <h3>Foto langsung dari kamera.</h3>
            <p>
              Kamera akan membuka mode fokus layar penuh dan memandu tiap sisi:
              depan kemasan, tabel gizi, lalu komposisi.
            </p>
            <Button
              onClick={() => (state === "requesting" ? stop() : start())}
              disabled={!active}
            >
              {state === "requesting" ? "Batalkan" : "Nyalakan kamera"}
            </Button>
          </div>
        )}
      </div>

      {isFullscreen ? (
        <div className="camera-fs-dock">
          {blurWarning && files.length > 0 && (
            <div className="camera-blur-alert" role="status">
              <span>
                Foto terakhir terlihat buram. Mundurkan HP ±15–20 cm
                {torchSupported ? " atau nyalakan senter" : ""} agar tulisan
                fokus.
              </span>
              <button
                type="button"
                className="camera-blur-retry"
                onClick={() => {
                  setBlurWarning(false);
                  onRemove(files.length - 1);
                }}
              >
                Hapus &amp; ulangi
              </button>
            </div>
          )}
          {selectionSummary}
          {thumbnailStrip}
          <div className="camera-capture-row">
            <div className="camera-dock-side">{galleryButton}</div>
            <button
              type="button"
              ref={shutter}
              className="camera-shutter"
              aria-label="Ambil foto label"
              disabled={files.length >= MAX_SCAN_PHOTOS || capturing || !active}
              onClick={capture}
            >
              <Camera size={26} aria-hidden />
            </button>
            <div className="camera-dock-side camera-dock-right">
              {files.length > 0 && onAnalyze ? (
                <Button
                  type="button"
                  className="camera-fs-submit"
                  onClick={() => {
                    stop();
                    onAnalyze();
                  }}
                >
                  Baca foto label
                </Button>
              ) : (
                <span className="camera-dock-count">
                  {files.length}/{MAX_SCAN_PHOTOS} foto
                </span>
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="camera-error">
              {error}
            </p>
          )}
        </div>
      ) : (
        <>
          {error && (
            <p role="alert" className="camera-error">
              {error}
            </p>
          )}
          {selectionSummary}
          {thumbnailStrip}
          <p className="camera-privacy">
            Pratinjau tetap di perangkat. Foto dikirim setelah Anda memilih Baca
            foto label.
          </p>
          {galleryButton}
        </>
      )}
    </div>
  );

  if (isFullscreen && typeof document !== "undefined") {
    return createPortal(cameraNode, document.body);
  }
  return cameraNode;
}
