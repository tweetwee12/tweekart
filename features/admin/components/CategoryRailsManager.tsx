"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

type RefOption = { slug: string; name: string };
type RailPayload = { eyebrow?: string; title?: string; category_slug?: string; sort?: "relevance" | "newest" };
type RailRow = { id: string; position: number; active: boolean; payload: RailPayload };

type Rail = { id: string; eyebrow: string; title: string; category_slug: string; sort: "relevance" | "newest" };

const ALL_CATEGORIES = ""; // category_slug "" = store-wide rail (e.g. New Arrivals)

// Admin editor for "category_products" homepage rails: add/remove rails and edit
// each rail's title, eyebrow, which category it pulls from (or "All categories"
// for a store-wide rail like New Arrivals), and sort order. Order + show/hide
// are handled by the generic section manager below it on the CMS page.
export function CategoryRailsManager({ initial, categories }: { initial: RailRow[]; categories: RefOption[] }) {
  const router = useRouter();
  const [rails, setRails] = useState<Rail[]>(() =>
    initial
      .sort((a, b) => a.position - b.position)
      .map(r => ({
        id: r.id,
        eyebrow: r.payload.eyebrow ?? "",
        title: r.payload.title ?? "",
        category_slug: r.payload.category_slug ?? "",
        sort: r.payload.sort ?? "relevance"
      }))
  );
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(idx: number, patch: Partial<Rail>) {
    setRails(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  async function saveAll() {
    setError(null);
    if (rails.some(r => !r.title.trim())) { setError("Every rail needs a title."); return; }
    setPending(true);
    try {
      for (const r of rails) {
        const res = await fetch("/api/admin/cms/sections", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: r.id,
            payload: {
              eyebrow: r.eyebrow.trim() || undefined,
              title: r.title.trim(),
              category_slug: r.category_slug || undefined,
              sort: r.sort
            }
          })
        });
        if (!res.ok) throw new Error();
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      router.refresh();
    } catch {
      setError("Couldn't save the rails. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function addRail() {
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/admin/cms/sections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          surface: "home",
          kind: "category_products",
          payload: { title: "New rail", category_slug: categories[0]?.slug ?? "", eyebrow: "", sort: "relevance" }
        })
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("Couldn't add a rail. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function removeRail(id: string) {
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/admin/cms/sections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("Couldn't remove the rail. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <div>
          <h2 className="font-display font-extrabold text-base">Product rails</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Each rail shows products on the homepage — pick one category, or &quot;All categories&quot; with
            &quot;Newest first&quot; for a store-wide New Arrivals rail. A rail hides itself if it has no live products.
          </p>
        </div>
        <button
          type="button"
          onClick={saveAll}
          disabled={pending || rails.length === 0}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save rails"}
        </button>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      <ul className="divide-y divide-ink-100">
        {rails.length === 0 && (
          <li className="text-center py-8 text-sm text-ink-500">No rails yet. Add one below.</li>
        )}
        {rails.map((r, idx) => (
          <li key={r.id} className="px-5 py-4 flex gap-4 items-start">
            <div className="flex-1 min-w-0 grid sm:grid-cols-2 gap-3">
              <Field label="Category">
                <select
                  value={r.category_slug}
                  onChange={e => update(idx, { category_slug: e.target.value })}
                  className={input()}
                >
                  <option value={ALL_CATEGORIES}>All categories (New Arrivals)</option>
                  {categories.map(c => (
                    <option key={c.slug} value={c.slug}>{c.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Sort">
                <select
                  value={r.sort}
                  onChange={e => update(idx, { sort: e.target.value as "relevance" | "newest" })}
                  className={input()}
                >
                  <option value="relevance">Relevance (default)</option>
                  <option value="newest">Newest first</option>
                </select>
              </Field>
              <Field label="Title">
                <input
                  value={r.title}
                  onChange={e => update(idx, { title: e.target.value })}
                  placeholder="e.g. Best of Monitors, or New Arrivals"
                  className={input()}
                  maxLength={60}
                />
              </Field>
              <Field label="Eyebrow (small label, optional)">
                <input
                  value={r.eyebrow}
                  onChange={e => update(idx, { eyebrow: e.target.value })}
                  placeholder="e.g. Displays"
                  className={input()}
                  maxLength={40}
                />
              </Field>
              <div className="flex items-end sm:col-span-2">
                <p className="text-[12px] text-ink-400">
                  View all → {r.category_slug ? `/category/${r.category_slug}` : "/products?sort=new"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => removeRail(r.id)}
              disabled={pending}
              className="text-ink-500 hover:text-danger-700 self-start pt-6 disabled:opacity-40"
              aria-label="Remove rail"
            >
              <Trash2 size={16} strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>

      <div className="px-5 py-4 border-t border-ink-100">
        <button
          type="button"
          onClick={addRail}
          disabled={pending}
          className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          <Plus size={16} strokeWidth={1.75} /> Add rail
        </button>
      </div>
    </section>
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
