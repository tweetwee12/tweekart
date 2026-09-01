"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, ArrowUp, ArrowDown, Upload, ImageOff } from "lucide-react";
import type { HeroPayload, HeroSlide } from "@/features/cms/types";
import { normalizeCmsHref } from "@/lib/cms-href";

type Props = { sectionId: string | null; payload: HeroPayload };

// The two uploadable image fields on a slide.
type ImageField = "image_url" | "mobile_image_url";

export function HeroSlidesManager({ sectionId, payload }: Props) {
  const router = useRouter();
  const [slides, setSlides] = useState<HeroSlide[]>(() => payload.slides ?? []);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  // Which image is uploading, keyed `${idx}:${field}` so the desktop and mobile
  // uploaders on the same slide spin independently.
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!sectionId) {
    return (
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Homepage slider</h2>
        <p className="text-sm text-ink-500 mt-2">
          No hero section exists for the homepage yet. Add a hero section first, then its slides can be edited here.
        </p>
      </section>
    );
  }

  function update(idx: number, patch: Partial<HeroSlide>) {
    setSlides(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }
  function add() {
    setSlides(prev => [...prev, { image_url: "", mobile_image_url: "", href: "", alt: "" }]);
  }
  function remove(idx: number) {
    setSlides(prev => prev.filter((_, i) => i !== idx));
  }
  function move(idx: number, dir: -1 | 1) {
    setSlides(prev => {
      const next = [...prev];
      const t = idx + dir;
      if (t < 0 || t >= next.length) return prev;
      [next[idx], next[t]] = [next[t], next[idx]];
      return next;
    });
  }

  async function uploadImage(idx: number, file: File, field: ImageField) {
    setError(null);
    setUploadingKey(`${idx}:${field}`);
    try {
      const presign = await fetch("/api/admin/cms/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      }).then(r => r.json());
      if (!presign.ok) {
        setError(presign.reason === "too_large" ? "Image must be under 8 MB." : "Couldn't start the upload.");
        return;
      }
      const put = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": presign.content_type },
        body: file
      });
      if (!put.ok) {
        setError("Upload failed. Please try again.");
        return;
      }
      update(idx, { [field]: presign.public_url });
    } catch {
      setError("Upload failed. Please try again.");
    } finally {
      setUploadingKey(null);
    }
  }

  async function save() {
    setPending(true);
    setError(null);
    const cleaned = slides
      .filter(s => s.image_url.trim())
      .map(s => ({
        image_url: s.image_url.trim(),
        mobile_image_url: s.mobile_image_url?.trim() || undefined,
        href: normalizeCmsHref(s.href),
        alt: s.alt?.trim() || undefined
      }));
    const res = await fetch("/api/admin/cms/sections", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: sectionId, payload: { ...payload, slides: cleaned } })
    });
    setPending(false);
    if (!res.ok) {
      setError("Couldn't save slides. Please try again.");
      return;
    }
    setSlides(cleaned);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <div>
          <h2 className="font-display font-extrabold text-base">Homepage slider</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Each slide links somewhere when clicked. Adding slides turns the hero into an image carousel.
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save slider"}
        </button>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      <ul className="divide-y divide-ink-100">
        {slides.length === 0 && (
          <li className="text-center py-8 text-sm text-ink-500">No slides yet. Add one below.</li>
        )}
        {slides.map((s, idx) => (
          <li key={idx} className="px-5 py-4 flex gap-4">
            <div className="flex flex-col pt-1">
              <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30" aria-label="Move slide up">
                <ArrowUp size={14} strokeWidth={1.75} className="mx-auto" />
              </button>
              <button type="button" onClick={() => move(idx, 1)} disabled={idx === slides.length - 1} className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30" aria-label="Move slide down">
                <ArrowDown size={14} strokeWidth={1.75} className="mx-auto" />
              </button>
            </div>

            <ImageUploader
              value={s.image_url}
              alt={s.alt}
              aspectClass="aspect-[1280/360]"
              uploading={uploadingKey === `${idx}:image_url`}
              onPick={file => uploadImage(idx, file, "image_url")}
            />

            <div className="flex-1 min-w-0 grid gap-3">
              <Field label="Desktop image URL">
                <input
                  value={s.image_url}
                  onChange={e => update(idx, { image_url: e.target.value })}
                  placeholder="https://… or upload an image"
                  className={input()}
                />
              </Field>

              {/* Mobile banner (2:1) — optional; falls back to the desktop image. */}
              <div className="rounded-md border border-ink-200 bg-[var(--bg-page)] p-3">
                <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Mobile banner (2:1) — optional</label>
                <p className="text-[11px] text-ink-500 mt-0.5 mb-2">
                  Shown on phones at a 2:1 ratio. If empty, the desktop image is used (cropped).
                </p>
                <div className="flex gap-3">
                  <ImageUploader
                    value={s.mobile_image_url ?? ""}
                    alt={s.alt}
                    aspectClass="aspect-[2/1]"
                    width="w-28"
                    uploading={uploadingKey === `${idx}:mobile_image_url`}
                    onPick={file => uploadImage(idx, file, "mobile_image_url")}
                  />
                  <input
                    value={s.mobile_image_url ?? ""}
                    onChange={e => update(idx, { mobile_image_url: e.target.value })}
                    placeholder="https://… or upload a phone image"
                    className={`${input()} flex-1 self-start`}
                  />
                </div>
              </div>

              <Field label="Links to (on click)">
                <input
                  value={s.href}
                  onChange={e => update(idx, { href: e.target.value })}
                  placeholder="/products/iphone-15  ·  /products?category=phones  ·  https://example.com"
                  className={input()}
                />
              </Field>
              <Field label="Alt text (accessibility, optional)">
                <input
                  value={s.alt ?? ""}
                  onChange={e => update(idx, { alt: e.target.value })}
                  placeholder="Describe the banner"
                  className={input()}
                />
              </Field>
            </div>

            <button type="button" onClick={() => remove(idx)} className="text-ink-500 hover:text-danger-700 self-start pt-1" aria-label="Remove slide">
              <Trash2 size={16} strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>

      <div className="px-5 py-4 border-t border-ink-100">
        <button
          type="button"
          onClick={add}
          className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100 inline-flex items-center gap-1.5"
        >
          <Plus size={16} strokeWidth={1.75} /> Add slide
        </button>
      </div>
    </section>
  );
}

function ImageUploader({
  value,
  alt,
  aspectClass,
  width = "w-44",
  uploading,
  onPick
}: {
  value: string;
  alt?: string;
  aspectClass: string;
  width?: string;
  uploading: boolean;
  onPick: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className={`shrink-0 ${width}`}>
      <div className={`${aspectClass} w-full bg-white rounded-md overflow-hidden border border-ink-200 flex items-center justify-center`}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={alt ?? ""} className="w-full h-full object-cover" />
        ) : (
          <ImageOff size={20} strokeWidth={1.5} className="text-ink-400" />
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className="mt-2 w-full h-9 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
      >
        <Upload size={14} strokeWidth={1.75} /> {uploading ? "Uploading…" : "Upload"}
      </button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
function input() {
  return "w-full h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500";
}
