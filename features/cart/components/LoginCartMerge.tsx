"use client";
import { useEffect } from "react";
import { useCart } from "../CartProvider";
import { clearGuestLines, readGuestLines } from "../guestStore";

// Mount once at the root of authenticated layouts. On first render after login,
// it POSTs any leftover guest cart lines from localStorage to /api/cart/merge,
// then clears localStorage and refreshes the cart view.
export function LoginCartMerge() {
  const { isAuth, refresh } = useCart();

  useEffect(() => {
    if (!isAuth) return;
    const guest = readGuestLines();
    if (guest.length === 0) return;
    fetch("/api/cart/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: guest })
    })
      .then(r => r.json())
      .then(() => {
        clearGuestLines();
        void refresh();
      })
      .catch(() => {});
  }, [isAuth, refresh]);

  return null;
}
