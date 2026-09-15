"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track, type TrackedEvent } from "./beacon";

// Classifies the current path into a tracked event, or null to skip.
// Internal staff surfaces (/admin, /seller, /agent) are not counted as traffic.
function classify(pathname: string): TrackedEvent | null {
  if (/^\/(admin|seller|agent)(\/|$)/.test(pathname)) return null;
  if (/^\/products\/[^/]+$/.test(pathname)) return "product_view";
  if (pathname === "/checkout" || pathname === "/b2b/checkout") return "checkout";
  if (/^\/orders\/[^/]+\/confirmation$/.test(pathname)) return "order_success";
  if (/^\/b2b\/orders\/[^/]+\/submitted$/.test(pathname)) return "order_success";
  return "page_view";
}

// Beacons one traffic event per route the visitor lands on, including
// client-side navigations (usePathname re-runs the effect on change).
// `product_click` is not sent from here — it is a card click, not a landing;
// see features/analytics/ProductClickTracker.
export function PageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const event_type = classify(pathname);
    if (!event_type) return;
    track(event_type, pathname);
  }, [pathname]);

  return null;
}
