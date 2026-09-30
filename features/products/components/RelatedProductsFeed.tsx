"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ProductCard } from "@/features/products/components/ProductCard";
import { activityForFeed, feedSeed, isPersonalizationOn, savedPincode } from "@/lib/recent-activity";
import type { Product } from "@/lib/types";

/**
 * "You may also like" at the foot of a product page: products like this one,
 * then — as the shopper keeps scrolling — the rest of the catalogue in their
 * own order, loaded 50 at a time (POST /api/feed/related, then
 * /api/feed/products through the same fixed id list, so nothing repeats).
 * Nothing is fetched until the section is about a screen away.
 */
export function RelatedProductsFeed({ productId, exclude }: { productId: string; exclude: string[] }) {
  const [items, setItems] = useState<Product[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  const feed = useRef<{ ids: string[]; cursor: number; pincode: string | null } | null>(null);
  const inFlight = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const excludeKey = exclude.join(",");

  const start = useCallback(async () => {
    if (inFlight.current || feed.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const on = isPersonalizationOn();
      const res = await fetch("/api/feed/related", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          product_id: productId,
          exclude: excludeKey ? excludeKey.split(",") : [],
          activity: on ? activityForFeed() : undefined,
          pincode: savedPincode(),
          seed: feedSeed(),
          off: !on
        })
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { ids?: string[]; items?: Product[]; consumed?: number; pincode?: string | null };
      const ids = data.ids ?? [];
      feed.current = { ids, cursor: data.consumed ?? 0, pincode: data.pincode ?? null };
      setItems(data.items ?? []);
      setDone(feed.current.cursor >= ids.length);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [productId, excludeKey]);

  const loadMore = useCallback(async () => {
    const f = feed.current;
    if (!f || inFlight.current || done) return;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/feed/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: f.ids.slice(f.cursor, f.cursor + 150), pincode: f.pincode })
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { items?: Product[]; consumed?: number };
      const batch = data.items ?? [];
      f.cursor += Math.max(1, data.consumed ?? 0);
      setItems(prev => {
        const seen = new Set((prev ?? []).map(p => p.id));
        return [...(prev ?? []), ...batch.filter(p => !seen.has(p.id))];
      });
      if (f.cursor >= f.ids.length) setDone(true);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [done]);

  // First load when the section comes within about a screen.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || items !== null || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) void start();
    }, { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [items, start]);

  // Then keep going as the grid's end comes into view.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || items === null || done || error || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) void loadMore();
    }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [items, done, error, loadMore]);

  // Nothing related and nothing else to show: leave no empty heading behind.
  if (items !== null && items.length === 0 && done) return null;

  return (
    <section ref={rootRef} className="mt-10 mb-12" aria-label="You may also like">
      <h2 className="font-display font-extrabold text-xl mb-3">You may also like</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
        {(items ?? []).map(p => (
          <ProductCard key={p.id} p={p} />
        ))}
        {loading && Array.from({ length: items === null ? 10 : 5 }, (_, i) => <CardSkeleton key={`sk-${i}`} />)}
      </div>
      <div ref={sentinelRef} className="h-px" aria-hidden="true" />
      <div className="mt-6 flex justify-center">
        {error ? (
          <button
            type="button"
            onClick={() => void (feed.current ? loadMore() : start())}
            className="h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600"
          >
            Try again
          </button>
        ) : !done && items !== null && !loading ? (
          <button
            type="button"
            onClick={() => void loadMore()}
            className="h-10 px-5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100"
          >
            Load more products
          </button>
        ) : null}
      </div>
    </section>
  );
}

// Same footprint as a ProductCard so the grid doesn't jump when a batch lands.
function CardSkeleton() {
  return (
    <div className="bg-white border border-ink-200 rounded-lg overflow-hidden animate-pulse">
      <div className="aspect-square bg-ink-100" />
      <div className="p-3.5 space-y-2">
        <div className="h-2.5 w-1/3 rounded bg-ink-100" />
        <div className="h-3 w-full rounded bg-ink-100" />
        <div className="h-3 w-2/3 rounded bg-ink-100" />
        <div className="h-4 w-1/2 rounded bg-ink-100 mt-1" />
      </div>
    </div>
  );
}
