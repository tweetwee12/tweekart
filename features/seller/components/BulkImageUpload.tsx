"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Copy, Check, X, Loader2, AlertCircle } from "lucide-react";

// Reuses the product image presign flow: POST filename/type/size -> presigned
// PUT URL + stable CDN URL -> PUT straight to R2. Same auth, size, and type
// limits as the single-image uploader on the product form.
const UPLOAD_URL = "/api/seller/products/upload-url";
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 8 * 1024 * 1024;

type Status = "uploading" | "done" | "error";
type Item = {
  id: string;
  name: string;
  previewUrl: string;
  status: Status;
  url?: string;
  error?: string;
};

function uploadError(reason?: string): string {
  switch (reason) {
    case "suspended":
      return "Account suspended";
    case "storage_unavailable":
      return "Storage unavailable";
    case "unsupported_type":
      return "Use JPG, PNG or WebP";
    case "too_large":
      return "Max 8 MB";
    default:
      return "Upload failed";
  }
}

export function BulkImageUpload({ suspended }: { suspended: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Revoke any outstanding object URLs when the page unmounts (removing an item
  // already revokes its own; this catches everything still on screen).
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  useEffect(
    () => () => {
      for (const it of itemsRef.current) if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    },
    []
  );

  const update = useCallback((id: string, patch: Partial<Item>) => {
    setItems(prev => prev.map(it => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const uploadOne = useCallback(
    async (item: Item, file: File) => {
      try {
        const r1 = await fetch(UPLOAD_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
        });
        const sig = await r1.json().catch(() => ({}));
        if (!sig.ok) {
          update(item.id, { status: "error", error: uploadError(sig.reason) });
          return;
        }
        const put = await fetch(sig.upload_url, {
          method: "PUT",
          headers: { "Content-Type": sig.content_type },
          body: file
        });
        if (!put.ok) {
          update(item.id, { status: "error", error: "Upload failed" });
          return;
        }
        update(item.id, { status: "done", url: sig.public_url });
      } catch {
        update(item.id, { status: "error", error: "Check your connection" });
      }
    },
    [update]
  );

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      if (suspended) return;
      for (const file of Array.from(files)) {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        // Client-side pre-check mirrors the API so bad files fail fast with a
        // clear reason instead of a round-trip.
        if (!ALLOWED.includes(file.type)) {
          setItems(prev => [
            ...prev,
            { id, name: file.name, previewUrl: "", status: "error", error: "Use JPG, PNG or WebP" }
          ]);
          continue;
        }
        if (file.size > MAX_BYTES) {
          setItems(prev => [
            ...prev,
            { id, name: file.name, previewUrl: "", status: "error", error: "Max 8 MB" }
          ]);
          continue;
        }
        const previewUrl = URL.createObjectURL(file);
        setItems(prev => [...prev, { id, name: file.name, previewUrl, status: "uploading" }]);
        void uploadOne({ id, name: file.name, previewUrl, status: "uploading" }, file);
      }
    },
    [suspended, uploadOne]
  );

  function remove(id: string) {
    setItems(prev => {
      const it = prev.find(x => x.id === id);
      if (it?.previewUrl) URL.revokeObjectURL(it.previewUrl);
      return prev.filter(x => x.id !== id);
    });
  }

  const done = items.filter(it => it.status === "done" && it.url);
  async function copyAll() {
    await navigator.clipboard.writeText(done.map(it => it.url).join("\n"));
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1500);
  }

  return (
    <div className="space-y-4">
      {/* Drop zone */}
      <div
        onDragOver={e => {
          e.preventDefault();
          if (!suspended) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        onClick={() => !suspended && inputRef.current?.click()}
        role="button"
        tabIndex={suspended ? -1 : 0}
        onKeyDown={e => {
          if ((e.key === "Enter" || e.key === " ") && !suspended) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        aria-label="Add images"
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors ${
          suspended
            ? "border-ink-200 bg-ink-100 cursor-not-allowed opacity-60"
            : dragOver
              ? "border-orange-500 bg-orange-50 cursor-pointer"
              : "border-ink-300 bg-[var(--bg-page)] hover:border-orange-500 cursor-pointer"
        }`}
      >
        <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-orange-500 text-white shadow-orange">
          <ImagePlus size={22} strokeWidth={2} />
        </span>
        <span className="font-display font-extrabold text-lg mt-1">Add images</span>
        <span className="text-sm text-ink-500">Drag and drop here, or click to browse</span>
        <span className="text-[12px] text-ink-400">JPG, PNG or WebP · up to 8 MB each</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={suspended}
          className="hidden"
          onChange={e => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {suspended && (
        <p className="text-[13px] font-semibold text-danger-700">
          Your account is suspended, so image upload is disabled.
        </p>
      )}

      {/* Uploaded gallery */}
      {items.length > 0 && (
        <div className="bg-white border border-ink-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-extrabold text-base">
              Uploaded{" "}
              <span className="text-ink-500 font-ui font-semibold text-sm">
                ({done.length}/{items.length})
              </span>
            </h2>
            {done.length > 0 && (
              <button
                type="button"
                onClick={() => void copyAll()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100"
              >
                {copiedAll ? <Check size={15} className="text-success-600" /> : <Copy size={15} />}
                {copiedAll ? "Copied" : "Copy all URLs"}
              </button>
            )}
          </div>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {items.map(it => (
              <ImageTile key={it.id} item={it} onRemove={() => remove(it.id)} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ImageTile({ item, onRemove }: { item: Item; onRemove: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!item.url) return;
    await navigator.clipboard.writeText(item.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <li className="relative rounded-lg border border-ink-200 overflow-hidden bg-ink-100 group">
      <div className="aspect-square flex items-center justify-center overflow-hidden">
        {item.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
        ) : (
          <AlertCircle size={22} className="text-danger-500" />
        )}
      </div>

      {/* Status overlay */}
      <div className="absolute inset-x-0 bottom-0 bg-white/95 border-t border-ink-100 px-2 py-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] text-ink-600 truncate" title={item.name}>
            {item.name}
          </span>
          {item.status === "done" && (
            <button
              type="button"
              onClick={() => void copy()}
              aria-label="Copy image URL"
              className="shrink-0 text-ink-500 hover:text-orange-600"
            >
              {copied ? <Check size={14} className="text-success-600" /> : <Copy size={14} />}
            </button>
          )}
        </div>
        <div className="text-[11px] font-semibold mt-0.5">
          {item.status === "uploading" && (
            <span className="inline-flex items-center gap-1 text-ink-500">
              <Loader2 size={12} className="animate-spin" /> Uploading…
            </span>
          )}
          {item.status === "done" && <span className="text-success-700">Uploaded</span>}
          {item.status === "error" && <span className="text-danger-700">{item.error}</span>}
        </div>
      </div>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${item.name}`}
        className="absolute top-1 right-1 inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/90 text-ink-600 hover:text-danger-700 shadow-sm opacity-0 group-hover:opacity-100 focus:opacity-100"
      >
        <X size={14} strokeWidth={2.5} />
      </button>
    </li>
  );
}
