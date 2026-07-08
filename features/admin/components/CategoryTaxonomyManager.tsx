"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Icons from "lucide-react";
import { ChevronDown, Plus, Trash2, GripVertical, Upload, X } from "lucide-react";
import {
  CATEGORY_SURFACE,
  CATEGORY_TAXONOMY_KIND,
  DEFAULT_TAXONOMY,
  type MainCategory,
  type SubCategory
} from "@/features/categories/taxonomy";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
function IconPreview({ name, url }: { name: string; url?: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="w-full h-full object-cover" />;
  }
  const Icon = ((Icons as unknown) as Record<string, LucideIcon>)[name] ?? Icons.Package;
  return <Icon size={18} strokeWidth={1.75} className="text-orange-600" />;
}

// File upload → presigned R2 PUT → returns the public URL, same flow the
// category-strip manager uses. Sets the tile's image_url on success.
function ImageUploadButton({
  value,
  onChange,
  onError
}: {
  value?: string;
  onChange: (url: string) => void;
  onError: (msg: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handle(file: File) {
    setBusy(true);
    onError("");
    try {
      const presign = await fetch("/api/admin/cms/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size, folder: "categories" })
      }).then(r => r.json());
      if (!presign.ok) {
        onError(presign.reason === "too_large" ? "Image must be under 8 MB." : "Couldn't start the upload.");
        return;
      }
      const put = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": presign.content_type },
        body: file
      });
      if (!put.ok) {
        onError("Upload failed. Please try again.");
        return;
      }
      onChange(presign.public_url);
    } catch {
      onError("Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) handle(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        title="Upload an image (max 8 MB)"
        className="h-9 px-2.5 rounded-md border border-ink-300 text-[12px] font-semibold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center gap-1 shrink-0"
      >
        <Upload size={13} strokeWidth={1.75} /> {busy ? "…" : value ? "Replace" : "Image"}
      </button>
    </>
  );
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const input = "w-full h-9 px-2.5 rounded-md border border-ink-300 text-[13px] outline-none focus:border-orange-500";

export function CategoryTaxonomyManager({
  sectionId,
  mains: initial
}: {
  sectionId: string | null;
  mains: MainCategory[];
}) {
  const router = useRouter();
  const [mains, setMains] = useState<MainCategory[]>(() =>
    initial.length ? structuredClone(initial) : structuredClone(DEFAULT_TAXONOMY)
  );
  const [open, setOpen] = useState<number | null>(0);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patchMain = (mi: number, p: Partial<MainCategory>) =>
    setMains(prev => prev.map((m, i) => (i === mi ? { ...m, ...p } : m)));
  const patchSub = (mi: number, si: number, p: Partial<SubCategory>) =>
    setMains(prev =>
      prev.map((m, i) => (i === mi ? { ...m, subs: m.subs.map((s, j) => (j === si ? { ...s, ...p } : s)) } : m))
    );
  const removeMain = (mi: number) => setMains(prev => prev.filter((_, i) => i !== mi));
  const removeSub = (mi: number, si: number) =>
    setMains(prev => prev.map((m, i) => (i === mi ? { ...m, subs: m.subs.filter((_, j) => j !== si) } : m)));
  const addSub = (mi: number) =>
    setMains(prev =>
      prev.map((m, i) => (i === mi ? { ...m, subs: [...m.subs, { slug: "", name: "", icon: "Package" }] } : m))
    );
  const addMain = () => {
    setMains(prev => [...prev, { slug: "", name: "", icon: "Package", subs: [] }]);
    setOpen(mains.length);
  };

  async function save() {
    setError(null);
    // Fill blank slugs from names; require a name everywhere.
    const cleaned: MainCategory[] = mains.map(m => ({
      ...m,
      slug: m.slug.trim() || slugify(m.name),
      image_url: m.image_url?.trim() || undefined,
      subs: m.subs.map(s => ({
        ...s,
        slug: s.slug.trim() || slugify(s.name),
        image_url: s.image_url?.trim() || undefined
      }))
    }));
    if (cleaned.some(m => !m.name.trim() || !m.slug)) {
      setError("Every main category needs a name.");
      return;
    }
    if (cleaned.some(m => m.subs.some(s => !s.name.trim() || !s.slug))) {
      setError("Every sub-category needs a name.");
      return;
    }
    setMains(cleaned);
    setPending(true);
    const payload = { mains: cleaned };
    const res = sectionId
      ? await fetch("/api/admin/cms/sections", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: sectionId, payload })
        })
      : await fetch("/api/admin/cms/sections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ surface: CATEGORY_SURFACE, kind: CATEGORY_TAXONOMY_KIND, payload })
        });
    setPending(false);
    if (!res.ok) {
      setError("Couldn't save. Please try again.");
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-extrabold text-base">Mobile category page</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Main categories (left rail) and their sub-categories on the <code>/categories</code> page. Each tile shows
            its uploaded image, or its lucide icon if none is set — click <strong>Image</strong> to upload one (JPEG,
            PNG, WebP, AVIF; max 8 MB), or paste an image URL. Changes may take a few minutes to appear.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {saved && <span className="text-[12px] text-success-700 font-semibold">Saved</span>}
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="p-4 space-y-3">
        {mains.map((m, mi) => {
          const isOpen = open === mi;
          return (
            <div key={mi} className="border border-ink-200 rounded-lg overflow-hidden">
              {/* Main row */}
              <div className="flex items-center gap-2 p-2.5 bg-ink-50">
                <GripVertical size={16} className="text-ink-300 shrink-0" />
                <span className="w-9 h-9 rounded-full overflow-hidden bg-orange-50 flex items-center justify-center shrink-0">
                  <IconPreview name={m.icon} url={m.image_url} />
                </span>
                <input
                  className={`${input} flex-1`}
                  placeholder="Main category name"
                  value={m.name}
                  onChange={e => patchMain(mi, { name: e.target.value })}
                />
                <input
                  className={`${input} w-32 hidden sm:block`}
                  placeholder="icon (lucide)"
                  value={m.icon}
                  onChange={e => patchMain(mi, { icon: e.target.value })}
                />
                <input
                  className={`${input} w-36 hidden lg:block`}
                  placeholder="image URL (optional)"
                  value={m.image_url ?? ""}
                  onChange={e => patchMain(mi, { image_url: e.target.value })}
                />
                <ImageUploadButton
                  value={m.image_url}
                  onChange={url => patchMain(mi, { image_url: url })}
                  onError={msg => setError(msg || null)}
                />
                {m.image_url && (
                  <button
                    type="button"
                    onClick={() => patchMain(mi, { image_url: undefined })}
                    aria-label="Remove image (reverts to icon)"
                    className="h-9 w-8 rounded-md hover:bg-ink-100 text-ink-500 inline-flex items-center justify-center shrink-0"
                  >
                    <X size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : mi)}
                  className="h-9 px-2 rounded-md hover:bg-ink-100 text-ink-600 inline-flex items-center gap-1 text-[12px] font-semibold shrink-0"
                >
                  {m.subs.length} subs
                  <ChevronDown size={15} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => removeMain(mi)}
                  aria-label="Remove category"
                  className="h-9 w-9 rounded-md hover:bg-danger-50 text-danger-600 inline-flex items-center justify-center shrink-0"
                >
                  <Trash2 size={16} />
                </button>
              </div>

              {/* Subs */}
              {isOpen && (
                <div className="p-2.5 space-y-2">
                  {m.subs.map((s, si) => (
                    <div key={si} className="flex items-center gap-2 pl-6">
                      <span className="w-8 h-8 rounded-full overflow-hidden bg-orange-50 flex items-center justify-center shrink-0">
                        <IconPreview name={s.icon} url={s.image_url} />
                      </span>
                      <input
                        className={`${input} flex-1`}
                        placeholder="Sub-category name"
                        value={s.name}
                        onChange={e => patchSub(mi, si, { name: e.target.value })}
                      />
                      <input
                        className={`${input} w-28 hidden sm:block`}
                        placeholder="slug"
                        value={s.slug}
                        onChange={e => patchSub(mi, si, { slug: e.target.value })}
                      />
                      <input
                        className={`${input} w-28 hidden sm:block`}
                        placeholder="icon"
                        value={s.icon}
                        onChange={e => patchSub(mi, si, { icon: e.target.value })}
                      />
                      <input
                        className={`${input} w-36 hidden lg:block`}
                        placeholder="image URL (optional)"
                        value={s.image_url ?? ""}
                        onChange={e => patchSub(mi, si, { image_url: e.target.value })}
                      />
                      <ImageUploadButton
                        value={s.image_url}
                        onChange={url => patchSub(mi, si, { image_url: url })}
                        onError={msg => setError(msg || null)}
                      />
                      {s.image_url && (
                        <button
                          type="button"
                          onClick={() => patchSub(mi, si, { image_url: undefined })}
                          aria-label="Remove image (reverts to icon)"
                          className="h-9 w-8 rounded-md hover:bg-ink-100 text-ink-500 inline-flex items-center justify-center shrink-0"
                        >
                          <X size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeSub(mi, si)}
                        aria-label="Remove sub-category"
                        className="h-9 w-9 rounded-md hover:bg-danger-50 text-danger-600 inline-flex items-center justify-center shrink-0"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => addSub(mi)}
                    className="ml-6 h-8 px-3 rounded-md border border-dashed border-ink-300 text-[12px] font-semibold text-ink-600 inline-flex items-center gap-1 hover:bg-ink-50"
                  >
                    <Plus size={14} /> Add sub-category
                  </button>
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={addMain}
          className="w-full h-10 rounded-md border border-dashed border-ink-300 text-[13px] font-semibold text-ink-600 inline-flex items-center justify-center gap-1.5 hover:bg-ink-50"
        >
          <Plus size={16} /> Add main category
        </button>
      </div>
    </section>
  );
}
