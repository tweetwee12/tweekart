"use client";

// Shared client-side beacon for /api/track. Extracted from PageTracker so the
// product-card click tracker sends an identically shaped event — same session
// id, same transport, same "analytics must never break the page" guarantees.

export type TrackedEvent = "page_view" | "product_view" | "product_click" | "checkout" | "order_success";

/** Anonymous per-tab id so sessions can be distinguished later; not PII. */
export function sessionId(): string {
  try {
    const key = "tk_sid";
    let v = sessionStorage.getItem(key);
    if (!v) {
      v = crypto.randomUUID();
      sessionStorage.setItem(key, v);
    }
    return v;
  } catch {
    // Private mode, or storage blocked. An empty id still counts as a hit; it
    // just can't be grouped into a session.
    return "";
  }
}

/**
 * Fire-and-forget. Uses sendBeacon where available because it survives the
 * page being torn down — which is exactly what happens on a card click, where
 * the navigation starts in the same tick as the event.
 */
export function track(event_type: TrackedEvent, path: string): void {
  const body = JSON.stringify({
    event_type,
    path,
    session_id: sessionId(),
    referrer: typeof document !== "undefined" ? document.referrer || null : null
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
    // keepalive lets the request outlive the navigation this click triggers.
    keepalive: true
  }).catch(() => {});
}
