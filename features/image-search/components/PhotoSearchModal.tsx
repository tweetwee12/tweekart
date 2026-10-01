"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Camera, ImageUp, Loader2, RotateCcw, Search, X } from "lucide-react";

/**
 * "Search by photo": take a photo or pick one, crop to the item, search.
 *
 * Camera: on phones the OS camera opens through <input capture> (the OS asks
 * for permission then, not before); on desktop getUserMedia is called only
 * when "Take a photo" is pressed. The chosen image is decoded in the browser
 * (EXIF orientation applied), cropped and re-encoded to a â‰¤1024 px JPEG â€”
 * re-encoding drops EXIF/GPS before anything is uploaded. The cropped JPEG is
 * kept in this tab's sessionStorage (for filters and "crop again") and sent to
 * /api/search/photo by the results page; nothing is stored on our servers.
 */

export const PHOTO_KEY = "tk_photo_query"; // cropped JPEG (data URL)
const SOURCE_KEY = "tk_photo_source"; // the uncropped image, for "crop again"
const MAX_SOURCE_SIDE = 2048;
const MAX_UPLOAD_SIDE = 1024;

type Box = { x: number; y: number; w: number; h: number }; // in image pixels
type Step = "choose" | "camera" | "crop";

function store(key: string, value: string | null) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // Storage full or blocked: the photo simply is not kept for "crop again".
  }
}

/** Decode a picked file (orientation applied) into a canvas no larger than MAX_SOURCE_SIDE. */
async function decodeToCanvas(src: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(src, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

function cropToJpeg(src: HTMLCanvasElement, b: Box): string {
  const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(b.w, b.h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(b.w * scale));
  c.height = Math.max(1, Math.round(b.h * scale));
  c.getContext("2d")!.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9);
}

export function PhotoSearchModal({ open, onClose, startWithSaved = false }: { open: boolean; onClose: () => void; startWithSaved?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  }, []);

  const reset = useCallback(() => {
    stopCamera();
    setStep("choose");
    setSource(null);
    setBox(null);
    setError(null);
    setBusy(false);
  }, [stopCamera]);

  const close = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const applyCanvas = useCallback((c: HTMLCanvasElement) => {
    setSource(c);
    const m = 0.05;
    setBox({ x: Math.round(c.width * m), y: Math.round(c.height * m), w: Math.round(c.width * (1 - 2 * m)), h: Math.round(c.height * (1 - 2 * m)) });
    setStep("crop");
    setError(null);
  }, []);

  // "Crop again" from the results page: start from the saved original.
  useEffect(() => {
    if (!open || !startWithSaved) return;
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(SOURCE_KEY);
    } catch {}
    if (!saved) return;
    void fetch(saved)
      .then(r => r.blob())
      .then(decodeToCanvas)
      .then(applyCanvas)
      .catch(() => setError("We couldn't reopen your photo. Choose it again."));
  }, [open, startWithSaved, applyCanvas]);

  // Esc closes; focus moves into the dialog when it opens.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("button, input, [tabindex]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, close]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (!/^image\//.test(f.type) && f.type !== "") {
      setError("That file isn't an image. Choose a photo (JPEG, PNG or WebP).");
      return;
    }
    if (f.size > 25 * 1024 * 1024) {
      setError("That photo is too large. Choose one under 25 MB.");
      return;
    }
    setBusy(true);
    try {
      applyCanvas(await decodeToCanvas(f));
    } catch {
      setError("We couldn't open that photo. Try a JPEG, PNG or WebP image.");
    } finally {
      setBusy(false);
    }
  }

  async function takePhoto() {
    setError(null);
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    if (touch || !navigator.mediaDevices?.getUserMedia) {
      captureRef.current?.click(); // the phone's camera app; it asks for permission itself
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setStep("camera");
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (e) {
      const name = (e as Error)?.name;
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access was blocked. Allow it in your browser's site settings, or upload a photo instead."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera was found. Upload a photo instead."
            : name === "NotReadableError"
              ? "Your camera is being used by another app. Close it, or upload a photo instead."
              : "Couldn't open the camera. Upload a photo instead."
      );
    }
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    stopCamera();
    applyCanvas(c);
  }

  function search() {
    if (!source || !box) return;
    setBusy(true);
    store(SOURCE_KEY, source.toDataURL("image/jpeg", 0.85));
    store(PHOTO_KEY, cropToJpeg(source, box));
    const target = "/search/photo";
    reset();
    onClose();
    // A new search on the results page itself needs a fresh render.
    if (window.location.pathname === target) window.dispatchEvent(new Event("tk-photo-search"));
    else router.push(target);
  }

  if (!open || typeof document === "undefined") return null;

  // Portalled to <body>: the search box sits inside the sticky header's
  // stacking context, where even z-[100] would stay under the mobile tab bar.
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center" onMouseDown={e => e.target === e.currentTarget && close()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="photo-search-title"
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-ink-100">
          <h2 id="photo-search-title" className="font-display font-extrabold text-lg">Search by photo</h2>
          <button type="button" onClick={close} aria-label="Close" className="p-1.5 rounded-md text-ink-500 hover:bg-ink-100">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          {step === "choose" && (
            <div className="space-y-3">
              <p className="text-sm text-ink-600">Take or upload a photo of an item. We&apos;ll show similar products from Tweekart sellers.</p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void takePhoto()}
                  className="h-28 rounded-xl border border-ink-200 hover:border-orange-500 hover:bg-orange-50 flex flex-col items-center justify-center gap-2 text-sm font-semibold text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <Camera size={24} strokeWidth={1.75} className="text-orange-600" /> Take a photo
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="h-28 rounded-xl border border-ink-200 hover:border-orange-500 hover:bg-orange-50 flex flex-col items-center justify-center gap-2 text-sm font-semibold text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <ImageUp size={24} strokeWidth={1.75} className="text-orange-600" /> Upload from gallery
                </button>
              </div>
              {busy && <p className="text-sm text-ink-500 inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Opening photoâ€¦</p>}
              <p className="text-[12px] text-ink-500">Your photo is only used for this search and is not saved.</p>
            </div>
          )}

          {step === "camera" && (
            <div className="space-y-3">
              <video ref={videoRef} playsInline muted className="w-full rounded-xl bg-black aspect-[4/3] object-cover" aria-label="Camera preview" />
              <div className="flex gap-2">
                <button type="button" onClick={capture} className="flex-1 h-11 rounded-md bg-orange-500 text-white font-bold hover:bg-orange-600">Capture</button>
                <button type="button" onClick={reset} className="h-11 px-4 rounded-md border border-ink-300 font-semibold text-ink-700 hover:bg-ink-100">Back</button>
              </div>
            </div>
          )}

          {step === "crop" && source && box && (
            <div className="space-y-3">
              <p className="text-sm text-ink-600">Drag the box around the item. Use the corners to resize.</p>
              <Cropper source={source} box={box} onChange={setBox} />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={search}
                  disabled={busy}
                  className="flex-1 min-w-[140px] h-11 rounded-md bg-orange-500 text-white font-bold hover:bg-orange-600 inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Search size={16} /> Search
                </button>
                <button type="button" onClick={reset} className="h-11 px-4 rounded-md border border-ink-300 font-semibold text-ink-700 hover:bg-ink-100 inline-flex items-center gap-1.5">
                  <RotateCcw size={15} /> Choose another
                </button>
                <button type="button" onClick={close} className="h-11 px-4 rounded-md font-semibold text-ink-600 hover:bg-ink-100">Cancel</button>
              </div>
            </div>
          )}

          {error && <p role="alert" className="mt-3 text-sm font-semibold text-danger-700">{error}</p>}
        </div>

        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={captureRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
    </div>,
    document.body
  );
}

/** A movable, resizable crop box. Pointer (mouse/touch) and keyboard: arrows move, Shift+arrows resize. */
function Cropper({ source, box, onChange }: { source: HTMLCanvasElement; box: Box; onChange: (b: Box) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const url = useRef<string>("");
  const [, force] = useState(0);
  if (!url.current) url.current = source.toDataURL("image/jpeg", 0.85);
  useEffect(() => {
    url.current = source.toDataURL("image/jpeg", 0.85);
    force(n => n + 1);
  }, [source]);

  const W = source.width;
  const H = source.height;
  const MIN = Math.max(24, Math.round(Math.min(W, H) * 0.08));
  const clamp = (b: Box): Box => {
    const w = Math.min(W, Math.max(MIN, b.w));
    const h = Math.min(H, Math.max(MIN, b.h));
    return { w, h, x: Math.min(W - w, Math.max(0, b.x)), y: Math.min(H - h, Math.max(0, b.y)) };
  };

  function startDrag(e: React.PointerEvent, mode: "move" | "nw" | "ne" | "sw" | "se") {
    e.preventDefault();
    e.stopPropagation();
    const rect = wrapRef.current!.getBoundingClientRect();
    const k = W / rect.width; // image px per screen px
    const sx = e.clientX;
    const sy = e.clientY;
    const start = box;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) * k;
      const dy = (ev.clientY - sy) * k;
      let b = { ...start };
      if (mode === "move") b = { ...b, x: start.x + dx, y: start.y + dy };
      if (mode === "nw") b = { x: start.x + dx, y: start.y + dy, w: start.w - dx, h: start.h - dy };
      if (mode === "ne") b = { x: start.x, y: start.y + dy, w: start.w + dx, h: start.h - dy };
      if (mode === "sw") b = { x: start.x + dx, y: start.y, w: start.w - dx, h: start.h + dy };
      if (mode === "se") b = { ...start, w: start.w + dx, h: start.h + dy };
      onChange(clamp(b));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function onKey(e: React.KeyboardEvent) {
    const step = Math.round(Math.min(W, H) * 0.03);
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const v = d[e.key];
    if (!v) return;
    e.preventDefault();
    onChange(clamp(e.shiftKey ? { ...box, w: box.w + v[0], h: box.h + v[1] } : { ...box, x: box.x + v[0], y: box.y + v[1] }));
  }

  const pct = (n: number, of: number) => `${(n / of) * 100}%`;
  const handle = "absolute w-5 h-5 bg-white border-2 border-orange-500 rounded-full touch-none";
  return (
    // Width capped so the height stays within 55vh while the box keeps the
    // photo's exact proportions (the crop percentages depend on it).
    <div
      ref={wrapRef}
      className="relative mx-auto select-none touch-none overflow-hidden rounded-lg"
      style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(55vh * ${W} / ${H}))` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url.current} alt="Your photo" className="absolute inset-0 w-full h-full rounded-lg" draggable={false} />
      <div
        role="group"
        aria-roledescription="crop area"
        tabIndex={0}
        aria-label={`Crop area, ${Math.round((box.w / W) * 100)}% by ${Math.round((box.h / H) * 100)}% of the photo. Arrow keys move it; Shift with arrow keys resizes it.`}
        onKeyDown={onKey}
        onPointerDown={e => startDrag(e, "move")}
        className="absolute border-2 border-white outline outline-2 outline-orange-500 cursor-move focus-visible:outline-4"
        style={{ left: pct(box.x, W), top: pct(box.y, H), width: pct(box.w, W), height: pct(box.h, H), boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)" }}
      >
        <span onPointerDown={e => startDrag(e, "nw")} className={`${handle} -left-2.5 -top-2.5 cursor-nwse-resize`} />
        <span onPointerDown={e => startDrag(e, "ne")} className={`${handle} -right-2.5 -top-2.5 cursor-nesw-resize`} />
        <span onPointerDown={e => startDrag(e, "sw")} className={`${handle} -left-2.5 -bottom-2.5 cursor-nesw-resize`} />
        <span onPointerDown={e => startDrag(e, "se")} className={`${handle} -right-2.5 -bottom-2.5 cursor-nwse-resize`} />
      </div>
    </div>
  );
}
