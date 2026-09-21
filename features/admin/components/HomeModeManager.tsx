"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ALL_PRODUCTS_PAGE_SIZE,
  DEFAULT_ALL_PRODUCTS_TITLE,
  HOME_MODE_KIND,
  HOME_MODE_SLOT
} from "@/features/cms/home-mode";
import type { HomeModePayload } from "@/features/cms/types";

// The "Show all products on the home page" switch. On = the homepage keeps its
// banners and its category tiles, and the curated rails below them are replaced
// by one infinite-scroll grid of the whole catalogue. Off = the curated page
// comes back exactly as it was; nothing is deleted either way.
//
// Persists through the shared CMS section routes: POST to mint the config row
// the first time, PATCH its payload after that.
export function HomeModeManager({
  sectionId,
  payload,
  hiddenCount
}: {
  sectionId: string | null;
  payload: HomeModePayload;
  hiddenCount: number;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(payload.enabled);
  const [title, setTitle] = useState(payload.title ?? DEFAULT_ALL_PRODUCTS_TITLE);
  const [sort, setSort] = useState<"relevance" | "newest">(payload.sort ?? "newest");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    setPending(true);
    const body: HomeModePayload = {
      enabled,
      title: title.trim() || DEFAULT_ALL_PRODUCTS_TITLE,
      sort
    };
    try {
      const res = sectionId
        ? await fetch("/api/admin/cms/sections", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: sectionId, payload: body })
          })
        : await fetch("/api/admin/cms/sections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              surface: "home",
              kind: HOME_MODE_KIND,
              slot: HOME_MODE_SLOT,
              payload: body
            })
          });
      if (!res.ok) throw new Error();
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      router.refresh();
    } catch {
      setError("Couldn't save the setting. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-extrabold text-base">Home page layout</h2>
          <p className="text-[12px] text-ink-500 mt-0.5">
            Show the whole catalogue on the home page instead of the curated sections.
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600 shrink-0"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save layout"}
        </button>
      </header>

      {error && (
        <div className="mx-5 mt-4 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      <div className="px-5 py-4 space-y-4">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => setEnabled(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[var(--tk-orange-500)]"
          />
          <span>
            <span className="block font-bold text-sm">Show all products on the home page</span>
            <span className="block text-[12px] text-ink-500 mt-0.5 max-w-2xl">
              The home page keeps its banners — the slider and the promo banner sliders —
              and its category tiles, so shoppers can still browse by category. Below
              those, one grid shows every live product, newest first,{" "}
              {ALL_PRODUCTS_PAGE_SIZE} at a time as the shopper scrolls. The product
              rails, flash sale, brands, testimonials and the service strip are hidden
              while this is on. Nothing is deleted: turn it off and the curated home page
              comes back exactly as it is set up below.
            </span>
          </span>
        </label>

        {enabled && hiddenCount > 0 && (
          <p className="text-[12px] text-ink-600 bg-ink-50 border border-ink-200 rounded-md px-3.5 py-2.5">
            <span className="font-bold">{hiddenCount}</span>{" "}
            {hiddenCount === 1 ? "section is" : "sections are"} hidden by this setting right now.
            They are still configured below and will return when it is switched off.
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-3 max-w-2xl">
          <div>
            <label htmlFor="home-mode-title" className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
              Heading above the grid
            </label>
            <input
              id="home-mode-title"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder={DEFAULT_ALL_PRODUCTS_TITLE}
              maxLength={60}
              disabled={!enabled}
              className="mt-1 w-full h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500 disabled:bg-ink-50 disabled:text-ink-400"
            />
          </div>
          <div>
            <label htmlFor="home-mode-sort" className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
              Order
            </label>
            <select
              id="home-mode-sort"
              value={sort}
              onChange={e => setSort(e.target.value as "relevance" | "newest")}
              disabled={!enabled}
              className="mt-1 w-full h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500 disabled:bg-ink-50 disabled:text-ink-400"
            >
              <option value="newest">Newest first (default)</option>
              <option value="relevance">Best rated first</option>
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}
