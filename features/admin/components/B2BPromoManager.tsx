"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { B2BPromoBannerItem } from "@/features/cms/types";
import { B2B_PROMO_SURFACE, B2B_PROMO_KIND, DEFAULT_B2B_PROMO_BANNERS } from "@/features/b2b/promo";

type Props = { sectionId: string | null; banners: B2BPromoBannerItem[] };

// Edits the two B2B home promo banners. Creates the cms_sections row on first
// save (POST) and updates it thereafter (PATCH) — no seed migration needed.
export function B2BPromoManager({ sectionId, banners }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<B2BPromoBannerItem[]>(() => {
    const base = banners.length > 0 ? banners : DEFAULT_B2B_PROMO_BANNERS;
    // Always edit exactly two banners.
    return [0, 1].map(i => base[i] ?? { title: "", href: "/b2b/products", theme: i === 0 ? "navy" : "orange" });
  });
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(idx: number, patch: Partial<B2BPromoBannerItem>) {
    setItems(prev => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }

  async function save() {
    setError(null);
    // Basic validation — title + href are required per banner.
    if (items.some(b => !b.title.trim() || !b.href.trim())) {
      setError("Each banner needs a title and a link.");
      return;
    }
    setPending(true);
    const payload = { banners: items };
    const res = sectionId
      ? await fetch("/api/admin/cms/sections", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: sectionId, payload })
        })
      : await fetch("/api/admin/cms/sections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ surface: B2B_PROMO_SURFACE, kind: B2B_PROMO_KIND, payload })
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

  const inputClass =
    "w-full h-9 px-3 rounded-md border border-ink-300 text-sm outline-none focus:border-orange-500";

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <div>
          <h2 className="font-display font-extrabold text-base">B2B home — promo banners</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            The two gradient banners on the B2B landing page. Text and links only.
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

      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
        {items.map((b, idx) => (
          <div key={idx} className="border border-ink-200 rounded-lg p-4 space-y-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-500">
              Banner {idx + 1}
            </div>
            <Field label="Eyebrow">
              <input className={inputClass} value={b.eyebrow ?? ""} onChange={e => update(idx, { eyebrow: e.target.value })} />
            </Field>
            <Field label="Title">
              <input className={inputClass} value={b.title} onChange={e => update(idx, { title: e.target.value })} />
            </Field>
            <Field label="Body">
              <textarea
                className="w-full min-h-[64px] px-3 py-2 rounded-md border border-ink-300 text-sm outline-none focus:border-orange-500"
                value={b.body ?? ""}
                onChange={e => update(idx, { body: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Button label">
                <input className={inputClass} value={b.cta_label ?? ""} onChange={e => update(idx, { cta_label: e.target.value })} placeholder="Shop now" />
              </Field>
              <Field label="Theme">
                <select
                  className={inputClass}
                  value={b.theme ?? "navy"}
                  onChange={e => update(idx, { theme: e.target.value as B2BPromoBannerItem["theme"] })}
                >
                  <option value="navy">Navy</option>
                  <option value="orange">Orange</option>
                </select>
              </Field>
            </div>
            <Field label="Link (href)">
              <input className={inputClass} value={b.href} onChange={e => update(idx, { href: e.target.value })} placeholder="/b2b/products" />
            </Field>
          </div>
        ))}
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[12px] font-semibold text-ink-700 block mb-1">{label}</span>
      {children}
    </label>
  );
}
