"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Classifies the current path into a tracked event, or null to skip.
// Internal staff surfaces (/admin, /seller, /agent) are not counted as traffic.
type EventType = "page_view" | "product_view" | "checkout" | "order_success";

function classify(pathname: string): EventType | null {
  if (/^\/(admin|seller|agent)(\/|$)/.test(pathname)) return null;
  if (/^\/products\/[^/]+$/.test(pathname)) return "product_view";
  if (pathname === "/checkout" || pathname === "/b2b/checkout") return "checkout";
  if (/^\/orders\/[^/]+\/confirmation$/.test(pathname)) return "order_success";
  if (/^\/b2b\/orders\/[^/]+\/submitted$/.test(pathname)) return "order_success";
  return "page_view";
}

// Anonymous per-tab id so we can later distinguish sessions; not PII.
function sessionId(): string {
  try {
    const key = "tk_sid";
    let v = sessionStorage.getItem(key);
    if (!v) {
      v = crypto.randomUUID();
      sessionStorage.setItem(key, v);
    }
    return v;
  } catch {
    return "";
  }
}

// Beacons one traffic event per route the visitor lands on, including
// client-side navigations (usePathname re-runs the effect on change).
export function PageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const event_type = classify(pathname);
    if (!event_type) return;

    const body = JSON.stringify({
      event_type,
      path: pathname,
      session_id: sessionId(),
      referrer: document.referrer || null
    });

    try {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon?.("/api/track", blob)) return;
    } catch {
      // fall through to fetch
    }
    fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true
    }).catch(() => {});
  }, [pathname]);

  return null;
}
