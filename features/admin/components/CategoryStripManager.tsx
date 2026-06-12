"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, ImageOff, X } from "lucide-react";
import type { CategoryCardsPayload } from "@/features/cms/types";

type Card = CategoryCardsPayload["cards"][0];
type Props = { sectionId: string | null; payload: CategoryCardsPayload };

export function CategoryStripManager({ sectionId, payload }: Props) {
  const router = useRouter();
  const [cards, setCards] = useState<Card[]>(() => payload.cards ?? []);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!sectionId) {
    return (
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Category strip images</h2>
        <p className="text-sm text-ink-500 mt-2">
          No category strip section found. Run the category seed migration first.
        </p>
      </section>
    );
  }

  function update(idx: number, patch: Partial<Card>) {
    setCards(prev => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }

  async function uploadImage(idx: number, file: File) {
    setError(null);
    setUploadingIdx(idx);
    try {
      const presign = await fetch("/api/admin/cms/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          content_type: file.type,
          size: file.size,
          folder: "categories",
        }),
      }).then(r => r.json());

      if (!presign.ok) {
        setError(presign.reason === "too_large" ? "Image must be under 8 MB." : "Couldn&apos;t start the upload.");
        return;
      }
      const put = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": presign.content_type },
        body: file,
      });
      if (!put.ok) { setError("Upload failed. Please try again."); return; }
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
    const res = await fetch("/api/admin/cms/sections", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: sectionId, payload: { cards } }),
    });
    setPending(false);
    if (!res.ok) { setError("Couldn&apos;t save. Please try again."); return; }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <div>
          <h2 className="font-display font-extrabold text-base">Category strip images</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Upload a photo for each category. If no image is set, the category icon shows instead.
            Accepts JPEG, PNG, WebP, AVIF — max 8 MB.
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save"}
        </button>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      <div className="p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-4">
        {cards.map((c, idx) => (
          <CardTile
            key={c.slug}
            card={c}
            uploading={uploadingIdx === idx}
            onUpload={file => uploadImage(idx, file)}
            onClear={() => update(idx, { image_url: undefined })}
          />
        ))}
      </div>
    </section>
  );
}

function CardTile({
  card,
  uploading,
  onUpload,
  onClear,
}: {
  card: Card;
  uploading: boolean;
  onUpload: (file: File) => void;
  onClear: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-1.5">
      {/* Thumbnail — matches the pill shape used on the storefront */}
      <div
        className="relative w-full aspect-[4/5] overflow-hidden border border-ink-200 bg-orange-50 flex items-center justify-center"
        style={{ borderRadius: "9999px 9999px 14px 14px" }}
      >
        {card.image_url ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card.image_url} alt={card.name} className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={onClear}
              title="Remove image (reverts to icon)"
              className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/90 border border-ink-200 flex items-center justify-center text-ink-500 hover:text-danger-700 shadow-sm"
            >
              <X size={12} strokeWidth={2.5} />
            </button>
          </>
        ) : (
          <ImageOff size={22} strokeWidth={1.5} className="text-ink-400" />
        )}
        {uploading && (
          <div className="absolute inset-0 bg-white/70 flex items-center justify-center text-[11px] font-bold text-orange-600">
            Uploading…
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) onUpload(f);
          e.target.value = "";
        }}
      />

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className="h-8 rounded-md border border-ink-300 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center justify-center gap-1"
      >
        <Upload size={12} strokeWidth={1.75} />
        {uploading ? "…" : card.image_url ? "Replace" : "Upload"}
      </button>

      <p className="text-[11px] font-semibold text-center text-ink-600 truncate px-1">{card.name}</p>
    </div>
  );
}
