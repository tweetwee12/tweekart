"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Plus, Trash2, Upload, X, Percent, Package, Pencil, Check, CornerUpRight } from "lucide-react";
import type { CategoryRow } from "@/features/admin/server/categories";

type Tree = { main: CategoryRow; subs: CategoryRow[] };

function buildTree(rows: CategoryRow[]): Tree[] {
  const mains = rows.filter(r => !r.parent_id);
  const byParent = new Map<string, CategoryRow[]>();
  for (const r of rows) {
    if (!r.parent_id) continue;
    byParent.set(r.parent_id, [...(byParent.get(r.parent_id) ?? []), r]);
  }
  return mains.map(main => ({ main, subs: byParent.get(main.id) ?? [] }));
}

function ImageUploadButton({
  value,
  onChange,
  onError
}: {
  value: string | null;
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
        body: JSON.stringify({
          filename: file.name,
          content_type: file.type,
          size: file.size,
          folder: "categories"
        })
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
          if (f) void handle(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        title="Upload a category image (max 8 MB)"
        className="h-8 px-2.5 rounded-md border border-ink-300 text-[12px] font-semibold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center gap-1 shrink-0"
      >
        <Upload size={13} strokeWidth={1.75} /> {busy ? "…" : value ? "Replace" : "Image"}
      </button>
    </>
  );
}

const input = "h-9 px-2.5 rounded-md border border-ink-300 text-[13px] outline-none focus:border-orange-500";

export function CategoryManager({ rows }: { rows: CategoryRow[] }) {
  const router = useRouter();
  const tree = buildTree(rows);

  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [newMainName, setNewMainName] = useState("");
  const [newSubName, setNewSubName] = useState<Record<string, string>>({});
  const [editingPct, setEditingPct] = useState<string | null>(null);
  const [pctValue, setPctValue] = useState("");
  const [editingName, setEditingName] = useState<string | null>(null);
  const [nameValue, setNameValue] = useState("");

  async function call(url: string, init: RequestInit, id: string) {
    setPendingId(id);
    setError(null);
    const res = await fetch(url, init);
    const out = await res.json().catch(() => ({}));
    setPendingId(null);
    if (!out?.ok) {
      setError(out?.reason ?? "Something went wrong. Try again.");
      return false;
    }
    router.refresh();
    return true;
  }

  async function createCategory(name: string, parentId: string | null) {
    const ok = await call(
      "/api/admin/categories",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parent_id: parentId })
      },
      parentId ?? "new-main"
    );
    if (ok) {
      if (parentId) setNewSubName(s => ({ ...s, [parentId]: "" }));
      else setNewMainName("");
    }
  }

  const setImage = (id: string, url: string | null) =>
    call(
      `/api/admin/categories/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: url })
      },
      id
    );

  const remove = (c: CategoryRow) => {
    if (!window.confirm(`Delete "${c.name}"? This can't be undone.`)) return;
    void call(`/api/admin/categories/${c.id}`, { method: "DELETE" }, c.id);
  };

  const saveName = async (id: string) => {
    const ok = await call(
      `/api/admin/categories/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nameValue })
      },
      id
    );
    if (ok) setEditingName(null);
  };

  // Re-file a category under another main, or back to top level (""). The
  // server refuses a move that would nest deeper than one level.
  const moveCategory = (id: string, parentId: string) =>
    call(
      `/api/admin/categories/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parent_id: parentId || null })
      },
      id
    );

  const saveCommission = async (id: string) => {
    const ok = await call(
      `/api/admin/categories/${id}/commission`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pct: Number(pctValue) })
      },
      id
    );
    if (ok) setEditingPct(null);
  };

  function CommissionCell({ c }: { c: CategoryRow }) {
    return editingPct === c.id ? (
      <span className="inline-flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={100}
          step="0.1"
          defaultValue={c.commission_pct}
          onChange={e => setPctValue(e.target.value)}
          autoFocus
          className="w-20 h-8 px-2 border border-ink-200 rounded text-sm text-right"
        />
        <button
          type="button"
          onClick={() => void saveCommission(c.id)}
          disabled={pendingId === c.id}
          className="text-[12px] font-bold text-orange-600 hover:text-orange-700 px-1"
        >
          Save
        </button>
        <button type="button" onClick={() => setEditingPct(null)} className="text-[12px] text-ink-500 px-1">
          Cancel
        </button>
      </span>
    ) : (
      <button
        type="button"
        onClick={() => {
          setEditingPct(c.id);
          setPctValue(String(c.commission_pct));
        }}
        className="inline-flex items-center gap-1 text-[13px] font-bold text-orange-600 hover:text-orange-700"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <Percent size={12} strokeWidth={1.75} />
        {c.commission_pct}%
      </button>
    );
  }

  // Rename in place. The draft lives in parent state (like the commission
  // cell) so this re-created-every-render function never loses focus.
  function NameCell({ c, strong }: { c: CategoryRow; strong?: boolean }) {
    return editingName === c.id ? (
      <span className="flex-1 min-w-[120px] inline-flex items-center gap-1">
        <input
          defaultValue={c.name}
          autoFocus
          onChange={e => setNameValue(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") void saveName(c.id);
            if (e.key === "Escape") setEditingName(null);
          }}
          className={`${input} flex-1 min-w-0`}
        />
        <button
          type="button"
          onClick={() => void saveName(c.id)}
          disabled={pendingId === c.id}
          aria-label="Save name"
          className="h-8 w-8 rounded-md hover:bg-ink-100 text-orange-600 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
        >
          <Check size={15} />
        </button>
        <button type="button" onClick={() => setEditingName(null)} className="text-[12px] text-ink-500 px-1 shrink-0">
          Cancel
        </button>
      </span>
    ) : (
      <button
        type="button"
        onClick={() => {
          setEditingName(c.id);
          setNameValue(c.name);
        }}
        title="Rename"
        className={`flex-1 min-w-[120px] text-left inline-flex items-center gap-1.5 group/name hover:text-orange-600 ${
          strong ? "font-semibold text-[14px]" : "text-[13px]"
        }`}
      >
        {c.name}
        <Pencil
          size={12}
          strokeWidth={1.75}
          className="text-ink-400 opacity-0 group-hover/name:opacity-100 shrink-0"
        />
      </button>
    );
  }

  // Move a category between mains. Hidden for a main that already has subs:
  // the one-level-deep rule means it cannot become a sub of anything.
  function MoveCell({ c }: { c: CategoryRow }) {
    const targets = tree.filter(t => t.main.id !== c.id).map(t => t.main);
    return (
      <span className="inline-flex items-center gap-1 shrink-0" title="Move to another main category">
        <CornerUpRight size={13} strokeWidth={1.75} className="text-ink-400" />
        <select
          value={c.parent_id ?? ""}
          onChange={e => void moveCategory(c.id, e.target.value)}
          disabled={pendingId === c.id}
          aria-label={`Move ${c.name}`}
          className="h-8 max-w-[140px] px-1.5 rounded-md border border-ink-300 bg-white text-[12px] text-ink-700 outline-none focus:border-orange-500 disabled:opacity-50"
        >
          <option value="">Top level</option>
          {targets.map(t => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </span>
    );
  }

  function Thumb({ c }: { c: CategoryRow }) {
    return (
      <span className="w-9 h-9 rounded-md overflow-hidden bg-orange-50 flex items-center justify-center shrink-0 border border-ink-100">
        {c.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.image_url} alt="" className="w-full h-full object-cover" />
        ) : (
          <Package size={16} strokeWidth={1.75} className="text-orange-600" />
        )}
      </span>
    );
  }

  function ProductCount({ c }: { c: CategoryRow }) {
    return (
      <Link
        href={`/admin/categories/${c.id}`}
        className="text-[12px] font-semibold text-ink-600 hover:text-orange-600 whitespace-nowrap"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {c.product_count} {c.product_count === 1 ? "product" : "products"}
      </Link>
    );
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      {error && (
        <div className="mx-4 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="p-4 space-y-3">
        {tree.map(({ main, subs }) => {
          const isOpen = open === main.id;
          return (
            <div key={main.id} className="border border-ink-200 rounded-lg overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 p-2.5 bg-ink-50">
                <Thumb c={main} />
                <NameCell c={main} strong />
                <span className="font-mono text-[11px] text-ink-500 hidden lg:inline">{main.slug}</span>
                {subs.length === 0 && <MoveCell c={main} />}
                <ProductCount c={main} />
                <CommissionCell c={main} />
                <ImageUploadButton
                  value={main.image_url}
                  onChange={url => void setImage(main.id, url)}
                  onError={msg => setError(msg || null)}
                />
                {main.image_url && (
                  <button
                    type="button"
                    onClick={() => void setImage(main.id, null)}
                    aria-label="Remove image"
                    className="h-8 w-8 rounded-md hover:bg-ink-100 text-ink-500 inline-flex items-center justify-center shrink-0"
                  >
                    <X size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : main.id)}
                  className="h-8 px-2 rounded-md hover:bg-ink-100 text-ink-600 inline-flex items-center gap-1 text-[12px] font-semibold shrink-0"
                >
                  {subs.length} subs
                  <ChevronDown size={15} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(main)}
                  disabled={pendingId === main.id}
                  aria-label="Delete category"
                  className="h-8 w-8 rounded-md hover:bg-danger-50 text-danger-600 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                >
                  <Trash2 size={16} />
                </button>
              </div>

              {isOpen && (
                <div className="p-2.5 space-y-2">
                  {subs.map(sub => (
                    <div key={sub.id} className="flex flex-wrap items-center gap-2 pl-6">
                      <Thumb c={sub} />
                      <NameCell c={sub} />
                      <span className="font-mono text-[11px] text-ink-500 hidden lg:inline">{sub.slug}</span>
                      <MoveCell c={sub} />
                      <ProductCount c={sub} />
                      <CommissionCell c={sub} />
                      <ImageUploadButton
                        value={sub.image_url}
                        onChange={url => void setImage(sub.id, url)}
                        onError={msg => setError(msg || null)}
                      />
                      {sub.image_url && (
                        <button
                          type="button"
                          onClick={() => void setImage(sub.id, null)}
                          aria-label="Remove image"
                          className="h-8 w-8 rounded-md hover:bg-ink-100 text-ink-500 inline-flex items-center justify-center shrink-0"
                        >
                          <X size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => remove(sub)}
                        disabled={pendingId === sub.id}
                        aria-label="Delete sub-category"
                        className="h-8 w-8 rounded-md hover:bg-danger-50 text-danger-600 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}

                  <div className="flex items-center gap-2 pl-6">
                    <input
                      className={`${input} flex-1`}
                      placeholder="New sub-category name"
                      value={newSubName[main.id] ?? ""}
                      onChange={e => setNewSubName(s => ({ ...s, [main.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      onClick={() => void createCategory(newSubName[main.id] ?? "", main.id)}
                      disabled={pendingId === main.id}
                      className="h-9 px-3 rounded-md border border-dashed border-ink-300 text-[12px] font-semibold text-ink-600 inline-flex items-center gap-1 hover:bg-ink-50 disabled:opacity-50 shrink-0"
                    >
                      <Plus size={14} /> Add sub-category
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div className="flex items-center gap-2">
          <input
            className={`${input} flex-1`}
            placeholder="New main category name"
            value={newMainName}
            onChange={e => setNewMainName(e.target.value)}
          />
          <button
            type="button"
            onClick={() => void createCategory(newMainName, null)}
            disabled={pendingId === "new-main"}
            className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus size={16} /> Add category
          </button>
        </div>
      </div>
    </section>
  );
}
