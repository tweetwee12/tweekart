"use client";
import { GUEST_CART_KEY, type GuestLine } from "./types";

const GUEST_COUPON_KEY = "tweekart_coupon";

export function readGuestCoupon(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(GUEST_COUPON_KEY);
}

export function writeGuestCoupon(code: string | null) {
  if (typeof window === "undefined") return;
  if (code) window.localStorage.setItem(GUEST_COUPON_KEY, code);
  else window.localStorage.removeItem(GUEST_COUPON_KEY);
}

// localStorage-backed guest cart store. Holds {product_id, qty} only — never prices.
// All hydration (names, prices, stock checks) happens server-side via /api/cart/validate.

export function readGuestLines(): GuestLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((l: unknown): l is GuestLine => {
        return !!l && typeof (l as GuestLine).product_id === "string" && typeof (l as GuestLine).qty === "number";
      })
      .map(l => ({ product_id: l.product_id, qty: Math.max(0, Math.floor(l.qty)) }))
      .filter(l => l.qty > 0);
  } catch {
    return [];
  }
}

export function writeGuestLines(lines: GuestLine[]) {
  if (typeof window === "undefined") return;
  const dedup = new Map<string, number>();
  for (const l of lines) {
    if (!l.product_id || l.qty <= 0) continue;
    dedup.set(l.product_id, (dedup.get(l.product_id) ?? 0) + l.qty);
  }
  const next: GuestLine[] = Array.from(dedup, ([product_id, qty]) => ({ product_id, qty }));
  window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent("tweekart_cart_changed"));
}

export function clearGuestLines() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(GUEST_CART_KEY);
  window.dispatchEvent(new CustomEvent("tweekart_cart_changed"));
}

export function setGuestQty(productId: string, qty: number) {
  const cur = readGuestLines();
  const idx = cur.findIndex(l => l.product_id === productId);
  if (qty <= 0) {
    if (idx >= 0) cur.splice(idx, 1);
  } else if (idx >= 0) {
    cur[idx].qty = qty;
  } else {
    cur.push({ product_id: productId, qty });
  }
  writeGuestLines(cur);
}

export function addGuestQty(productId: string, delta: number) {
  const cur = readGuestLines();
  const idx = cur.findIndex(l => l.product_id === productId);
  const next = (idx >= 0 ? cur[idx].qty : 0) + delta;
  setGuestQty(productId, next);
}
