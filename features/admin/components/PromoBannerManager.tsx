"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, ArrowUp, ArrowDown, Upload, ImageOff } from "lucide-react";
import type { DualBannerPayload } from "@/features/cms/types";
import { normalizeCmsHref } from "@/lib/cms-href";

type Banner = { image_url: string; href: string; alt?: string };
type Props = { sectionId: string | null; payload: DualBannerPayload; label?: string };

export function PromoBannerManager({ sectionId, payload, label }: Props) {
  const heading = label ?? "Promo banner slider";
  const router = useRouter();
  const [banners, setBanners] = useState<Banner[]>(() => payload.banners ?? []);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!sectionId) {
    return (
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">{heading}</h2>
        <p className="text-sm text-ink-500 mt-2">
          No promo-banner section exists for the homepage yet. Add a <code>dual_banner</code> section first, then its banners can be edited here.
        </p>
      </section>
    );
  }

  function update(idx: number, patch: Partial<Banner>) {
    setBanners(prev => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }
  function add() {
    setBanners(prev => [...prev, { image_url: "", href: "", alt: "" }]);
  }
  function remove(idx: number) {
    setBanners(prev => prev.filter((_, i) => i !== idx));
  }
  function move(idx: number, dir: -1 | 1) {
    setBanners(prev => {
      const next = [...prev];
      const t = idx + dir;
      if (t < 0 || t >= next.length) return prev;
      [next[idx], next[t]] = [next[t], next[idx]];
      return next;
    });
  }

  async function uploadImage(idx: number, file: File) {
    setError(null);
    setUploadingIdx(idx);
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
      update(idx, { image_url: presign.public_url });
    } catch {
      setError("Upload failed. Please try again.");
    } finally {
      setUploadingIdx(null);
    }
  }

  async function save() {
    setPending(true);
    setError(null);
    const cleaned = banners
      .filter(b => b.image_url.trim())
      .map(b => ({
        image_url: b.image_url.trim(),
        href: normalizeCmsHref(b.href),
        alt: b.alt?.trim() || undefined
      }));
    const res = await fetch("/api/admin/cms/sections", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: sectionId, payload: { ...payload, banners: cleaned } })
    });
    setPending(false);
    if (!res.ok) {
      setError("Couldn't save banners. Please try again.");
      return;
    }
    setBanners(cleaned);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <div>
          <h2 className="font-display font-extrabold text-base">{heading}</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Auto-rotating 2:1 banners below the hero. Upload images at a 2:1 ratio (e.g. 1200×600).
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save banners"}
        </button>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      <ul className="divide-y divide-ink-100">
        {banners.length === 0 && (
          <li className="text-center py-8 text-sm text-ink-500">No banners yet. Add one below.</li>
        )}
        {banners.map((b, idx) => (
          <li key={idx} className="px-5 py-4 flex gap-4">
            <div className="flex flex-col pt-1">
              <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30" aria-label="Move banner up">
                <ArrowUp size={14} strokeWidth={1.75} className="mx-auto" />
              </button>
              <button type="button" onClick={() => move(idx, 1)} disabled={idx === banners.length - 1} className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30" aria-label="Move banner down">
                <ArrowDown size={14} strokeWidth={1.75} className="mx-auto" />
              </button>
            </div>

            <BannerImage banner={b} idx={idx} uploading={uploadingIdx === idx} onPick={uploadImage} />

            <div className="flex-1 min-w-0 grid gap-3">
              <Field label="Image URL (2:1)">
                <input
                  value={b.image_url}
                  onChange={e => update(idx, { image_url: e.target.value })}
                  placeholder="https://… or upload an image"
                  className={input()}
                />
              </Field>
              <Field label="Links to (on click)">
                <input
                  value={b.href}
                  onChange={e => update(idx, { href: e.target.value })}
                  placeholder="/products/iphone-15  ·  /products?category=phones  ·  https://example.com"
                  className={input()}
                />
              </Field>
              <Field label="Alt text (accessibility, optional)">
                <input
                  value={b.alt ?? ""}
                  onChange={e => update(idx, { alt: e.target.value })}
                  placeholder="Describe the banner"
                  className={input()}
                />
              </Field>
            </div>

            <button type="button" onClick={() => remove(idx)} className="text-ink-500 hover:text-danger-700 self-start pt-1" aria-label="Remove banner">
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
          <Plus size={16} strokeWidth={1.75} /> Add banner
        </button>
      </div>
    </section>
  );
}

function BannerImage({
  banner,
  idx,
  uploading,
  onPick
}: {
  banner: Banner;
  idx: number;
  uploading: boolean;
  onPick: (idx: number, file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="shrink-0 w-44">
      <div className="aspect-[2/1] w-full bg-[var(--bg-page)] rounded-md overflow-hidden border border-ink-200 flex items-center justify-center">
        {banner.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={banner.image_url} alt={banner.alt ?? ""} className="w-full h-full object-cover" />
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
          if (f) onPick(idx, f);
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
