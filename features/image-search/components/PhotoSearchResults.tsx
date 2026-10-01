"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Crop, ImageUp, Loader2, Search } from "lucide-react";
import { ProductCard } from "@/features/products/components/ProductCard";
import { savedPincode } from "@/lib/recent-activity";
import type { Product } from "@/lib/types";
import { PHOTO_KEY, PhotoSearchModal } from "./PhotoSearchModal";

/**
 * Results of a search by photo: "Similar products" in the storefront's own
 * product cards, with category and price filters, the saved delivery PIN code
 * applied, and Load more through the fixed ranked list. The cropped photo
 * lives only in this tab (sessionStorage) and is re-sent when filters change.
 */

type Result = {
  ids: string[];
  items: Product[];
  consumed: number;
  variants: Record<string, string>;
  categories: Array<{ slug: string; name: string; count: number }>;
  pincode: string | null;
  unserviceable: boolean;
};

function readPhoto(): string | null {
  try {
    return sessionStorage.getItem(PHOTO_KEY);
  } catch {
    return null;
  }
}

export function PhotoSearchResults() {
  const [photo, setPhoto] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [modal, setModal] = useState<null | "new" | "crop">(null);
  const cursor = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);

  const run = useCallback(async (img: string, f: { category: string; priceMin: string; priceMax: string }) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setItems([]);
    try {
      const blob = await (await fetch(img)).blob();
      const form = new FormData();
      form.set("image", blob, "photo.jpg");
      if (f.category) form.set("category", f.category);
      if (f.priceMin) form.set("price_min", f.priceMin);
      if (f.priceMax) form.set("price_max", f.priceMax);
      const pin = savedPincode();
      if (pin) form.set("pincode", pin);
      const res = await fetch("/api/search/photo", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Result & { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setError(data.message ?? "Search by photo isn't available right now. Try searching by name.");
        return;
      }
      setResult(data);
      setItems(data.items);
      cursor.current = data.consumed;
    } catch {
      setError("Couldn't reach Tweekart. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Start (and restart after a new photo from the modal on this page).
  useEffect(() => {
    const start = () => {
      const img = readPhoto();
      setPhoto(img);
      setReady(true);
      setCategory("");
      setPriceMin("");
      setPriceMax("");
      if (img) void run(img, { category: "", priceMin: "", priceMax: "" });
    };
    start();
    window.addEventListener("tk-photo-search", start);
    return () => window.removeEventListener("tk-photo-search", start);
  }, [run]);

  const loadMore = useCallback(async () => {
    if (!result || more || cursor.current >= result.ids.length) return;
    setMore(true);
    try {
      const res = await fetch("/api/feed/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: result.ids.slice(cursor.current, cursor.current + 150), pincode: result.pincode })
      });
      const data = (await res.json()) as { items?: Product[]; consumed?: number };
      cursor.current += Math.max(1, data.consumed ?? 0);
      setItems(prev => {
        const seen = new Set(prev.map(p => p.id));
        return [...prev, ...(data.items ?? []).filter(p => !seen.has(p.id))];
      });
    } catch {
      setError("Couldn't load more products.");
    } finally {
      setMore(false);
    }
  }, [result, more]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !result || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(e => e.some(x => x.isIntersecting) && void loadMore(), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [result, loadMore]);

  const applyFilters = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (photo) void run(photo, { category, priceMin, priceMax });
  };
  const hasMore = !!result && cursor.current < result.ids.length;

  return (
    <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 md:py-8">
      <div className="flex items-start gap-4">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Your search photo" className="w-20 h-20 md:w-24 md:h-24 rounded-lg object-cover border border-ink-200 shrink-0" />
        )}
        <div className="min-w-0">
          <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight">Similar products</h1>
          <p className="text-[13px] text-ink-600 mt-1">
            Products that look like your photo. They may not be the exact item — check the details before you buy.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => setModal("crop")} disabled={!photo} className="h-9 px-3 rounded-md border border-ink-300 text-[13px] font-semibold text-ink-700 hover:bg-ink-100 inline-flex items-center gap-1.5 disabled:opacity-50">
              <Crop size={14} /> Crop again
            </button>
            <button type="button" onClick={() => setModal("new")} className="h-9 px-3 rounded-md border border-ink-300 text-[13px] font-semibold text-ink-700 hover:bg-ink-100 inline-flex items-center gap-1.5">
              <ImageUp size={14} /> New photo
            </button>
          </div>
        </div>
      </div>

      {photo && (
        <form onSubmit={applyFilters} className="mt-5 flex flex-wrap items-end gap-3 bg-white border border-ink-200 rounded-xl p-3">
          <label className="text-[12px] font-semibold text-ink-600">
            Category
            <select value={category} onChange={e => setCategory(e.target.value)} className="mt-1 block h-9 min-w-[180px] rounded-md border border-ink-200 px-2 text-sm text-ink-900">
              <option value="">All categories</option>
              {(result?.categories ?? []).map(c => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
              {category && !result?.categories.some(c => c.slug === category) && <option value={category}>{category}</option>}
            </select>
          </label>
          <label className="text-[12px] font-semibold text-ink-600">
            Min price (₹)
            <input value={priceMin} onChange={e => setPriceMin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="mt-1 block h-9 w-28 rounded-md border border-ink-200 px-2 text-sm" />
          </label>
          <label className="text-[12px] font-semibold text-ink-600">
            Max price (₹)
            <input value={priceMax} onChange={e => setPriceMax(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="mt-1 block h-9 w-28 rounded-md border border-ink-200 px-2 text-sm" />
          </label>
          <button type="submit" disabled={loading} className="h-9 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-900 disabled:opacity-50">Apply</button>
          {result?.pincode && <span className="text-[12px] text-ink-500">Delivering to {result.pincode}</span>}
        </form>
      )}

      <div className="mt-6">
        {!ready ? null : !photo ? (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
            <p className="text-sm text-ink-600">Take or upload a photo to find similar products.</p>
            <button type="button" onClick={() => setModal("new")} className="mt-4 h-10 px-5 rounded-md bg-orange-500 text-white font-bold hover:bg-orange-600">Search by photo</button>
          </div>
        ) : loading ? (
          <div className="text-sm text-ink-600 inline-flex items-center gap-2" role="status">
            <Loader2 size={16} className="animate-spin" /> Looking for similar products…
          </div>
        ) : error ? (
          <div role="alert" className="bg-white border border-ink-200 rounded-xl p-6 text-sm text-ink-700">
            {error}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={applyFilters} className="h-9 px-4 rounded-md border border-ink-300 font-semibold hover:bg-ink-100">Try again</button>
              <Link href="/products" className="h-9 px-4 rounded-md border border-ink-300 font-semibold hover:bg-ink-100 inline-flex items-center gap-1.5"><Search size={14} /> Search by name</Link>
            </div>
          </div>
        ) : result && items.length === 0 ? (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
            <h2 className="font-display font-extrabold text-lg">No similar products found</h2>
            <p className="text-sm text-ink-600 mt-1">
              {result.unserviceable
                ? `We don't deliver to ${result.pincode} yet.`
                : "Try cropping closer to the item, another photo, or fewer filters."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => setModal("crop")} className="h-10 px-4 rounded-md border border-ink-300 font-semibold hover:bg-ink-100 inline-flex items-center gap-1.5"><Crop size={15} /> Crop again</button>
              <button type="button" onClick={() => setModal("new")} className="h-10 px-4 rounded-md border border-ink-300 font-semibold hover:bg-ink-100 inline-flex items-center gap-1.5"><ImageUp size={15} /> Upload another photo</button>
              <Link href="/products" className="h-10 px-4 rounded-md bg-orange-500 text-white font-bold hover:bg-orange-600 inline-flex items-center gap-1.5"><Search size={15} /> Search by name</Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
              {items.map(p => (
                <ProductCard key={p.id} p={p} variantId={result?.variants[p.id] ?? null} />
              ))}
            </div>
            <div ref={sentinel} className="h-px" aria-hidden="true" />
            <div className="mt-6 flex justify-center">
              {more ? (
                <Loader2 size={20} className="animate-spin text-ink-500" />
              ) : hasMore ? (
                <button type="button" onClick={() => void loadMore()} className="h-10 px-5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100">Load more products</button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <PhotoSearchModal open={modal !== null} startWithSaved={modal === "crop"} onClose={() => setModal(null)} />
    </div>
  );
}
