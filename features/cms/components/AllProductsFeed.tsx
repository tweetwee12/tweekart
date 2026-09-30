"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ProductCard } from "@/features/products/components/ProductCard";
import Link from "next/link";
import { ALL_PRODUCTS_PAGE_SIZE } from "../home-mode";
import { activityForFeed, feedSeed, isPersonalizationOn, savedPincode } from "@/lib/recent-activity";
import type { Product } from "@/lib/types";

/**
 * The homepage "all products" feed: one flat grid of the whole live catalogue,
 * shown when the CMS switch "Show all products on the home page" is on.
 *
 * Page 1 arrives rendered with the (ISR-cached) page, so the first 50 products
 * are in the HTML and indexable. Each further page of 50 is fetched from the
 * public /api/products as the shopper reaches the end of the grid.
 *
 * A client component on purpose — but it reads no cookies and calls no
 * server action, so the homepage itself stays static/ISR.
 */
export function AllProductsFeed({
  title,
  sort,
  initial,
  total
}: {
  title: string;
  sort: "relevance" | "new";
  initial: Product[];
  total: number;
}) {
  const [items, setItems] = useState<Product[]>(initial);
  // `total` arrives with the ISR-cached first page, so it can be stale by the
  // time the shopper scrolls. Every response carries a fresh count; tracking it
  // keeps the stop condition honest when the catalogue shrinks under us (asking
  // for a page past the end is a 500 from PostgREST, not an empty list).
  const [count, setCount] = useState(total);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  // Set when a page comes back short: the catalogue ended, whatever `total`
  // said when the page was cached.
  const [exhausted, setExhausted] = useState(initial.length < ALL_PRODUCTS_PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Guards against a second fetch for the same page while one is in flight —
  // the observer can fire again before React has committed `loading`.
  const inFlight = useRef(false);

  // Personalised order (migration 092, features/recommendations). The cached
  // HTML carries the CMS order; once the page is up, this shopper's ranked id
  // list replaces it and every further page follows that list, so nothing
  // repeats or reshuffles mid-scroll. Off → the CMS order, exactly as before.
  const feed = useRef<{ ids: string[]; cursor: number; pincode: string | null } | null>(null);
  /** The shopper has loaded a second page: the first can no longer be swapped. */
  const paged = useRef(false);
  const [personal, setPersonal] = useState(false);
  const [notServed, setNotServed] = useState<string | null>(null);

  useEffect(() => {
    if (!isPersonalizationOn()) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/feed/home", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ activity: activityForFeed(), pincode: savedPincode(), seed: feedSeed() })
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          off?: boolean;
          ids?: string[];
          items?: Product[];
          consumed?: number;
          pincode?: string | null;
          unserviceable?: boolean;
        };
        // Too late to swap if the shopper already paged on, or the account is switched off.
        if (cancelled || data.off || !data.ids || paged.current || inFlight.current) return;
        const ids = data.ids;
        const cursor = data.consumed ?? 0;
        feed.current = { ids, cursor, pincode: data.pincode ?? null };
        setItems(data.items ?? []);
        setCount(ids.length);
        setExhausted(cursor >= ids.length);
        setPersonal(true);
        setNotServed(data.unserviceable && data.pincode ? data.pincode : null);
      } catch {
        // Keep the CMS order.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const done = exhausted || (!personal && items.length >= count);

  const loadMore = useCallback(async () => {
    if (inFlight.current || done) return;
    inFlight.current = true;
    paged.current = true;
    setLoading(true);
    setError(false);
    const next = page + 1;
    try {
      let batch: Product[];
      const f = feed.current;
      if (personal && f) {
        const res = await fetch("/api/feed/products", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: f.ids.slice(f.cursor, f.cursor + 150), pincode: f.pincode })
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { items?: Product[]; consumed?: number };
        batch = data.items ?? [];
        f.cursor += Math.max(1, data.consumed ?? 0);
        if (f.cursor >= f.ids.length) setExhausted(true);
      } else {
        const res = await fetch(
          `/api/products?page=${next}&pageSize=${ALL_PRODUCTS_PAGE_SIZE}&sort=${sort}`,
          { headers: { Accept: "application/json" } }
        );
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { items?: Product[]; total?: number };
        batch = data.items ?? [];
        if (typeof data.total === "number") setCount(data.total);
        if (batch.length < ALL_PRODUCTS_PAGE_SIZE) setExhausted(true);
      }
      setItems(prev => {
        // The catalogue can change between the cached first page and this
        // fetch, so drop anything already on screen rather than rendering a
        // duplicate key.
        const seen = new Set(prev.map(p => p.id));
        return [...prev, ...batch.filter(p => !seen.has(p.id))];
      });
      setPage(next);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [done, page, sort, personal]);

  // Auto-load when the sentinel below the grid comes into view. `rootMargin`
  // starts the fetch roughly a screen early so the grid keeps growing without
  // the shopper hitting a gap. After a failure we stop observing and wait for
  // the retry button, so a broken network can't spin.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || done || error) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [done, error, loadMore]);

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-10 md:mt-12">
      {/* No visible product count: the storefront should not lead with how much
          catalogue there is. The count is still announced to screen readers
          below, where it tells someone scrolling how far through the grid they
          are rather than sizing up the shop. */}
      <div className="mb-4">
        <h2 className="font-display font-extrabold text-xl md:text-2xl tracking-tight">{title}</h2>
      </div>

      {notServed && items.length === 0 && (
        <p className="text-[13px] text-ink-600 mb-3">
          We don&apos;t deliver to {notServed} yet. Check another PIN code on any product page.
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
        {items.map(p => (
          <ProductCard key={p.id} p={p} />
        ))}
        {loading && Array.from({ length: 5 }, (_, i) => <CardSkeleton key={`sk-${i}`} />)}
      </div>

      {/* Announced politely so a screen reader hears the grid grow. */}
      <p aria-live="polite" className="sr-only">
        {loading ? "Loading more products" : `Showing ${items.length} of ${count} products`}
      </p>

      <div ref={sentinelRef} className="h-px" aria-hidden="true" />

      <div className="mt-6 flex justify-center">
        {error ? (
          <div className="text-center">
            <p className="text-[13px] text-ink-600">Couldn&apos;t load more products.</p>
            <button
              type="button"
              onClick={() => void loadMore()}
              className="mt-2 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
            >
              Try again
            </button>
          </div>
        ) : done ? (
          items.length > ALL_PRODUCTS_PAGE_SIZE && (
            <p className="text-[13px] text-ink-500">You&apos;ve seen every product.</p>
          )
        ) : (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loading}
            className="h-10 px-5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
          >
            {loading ? "Loading…" : "Load more products"}
          </button>
        )}
      </div>

      {personal && (
        <p className="mt-3 text-center text-[12px] text-ink-500">
          <Link href="/recommendations" className="hover:text-ink-700 hover:underline">
            Why these products?
          </Link>
        </p>
      )}
    </section>
  );
}

// Same footprint as a ProductCard (square image + two text lines) so the grid
// doesn't jump when a batch lands.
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
