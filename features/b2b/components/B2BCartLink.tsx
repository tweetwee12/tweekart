"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShoppingCart } from "lucide-react";

// Bulk-cart nav link with a live count badge (distinct products in the cart).
// Syncs three ways: on mount, on B2B route change (catches edits made on the
// cart page), and instantly via the `b2b-cart-changed` event the catalog grid
// fires after an add.
export const B2B_CART_EVENT = "b2b-cart-changed";

export function B2BCartLink() {
  const [count, setCount] = useState<number | null>(null);
  const pathname = usePathname();

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/b2b/cart");
      if (!r.ok) return;
      const data = await r.json();
      setCount(Array.isArray(data.lines) ? data.lines.length : 0);
    } catch {
      // ignore — leave the badge as-is on a transient failure
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, pathname]);

  useEffect(() => {
    function onChanged(e: Event) {
      const detail = (e as CustomEvent<{ count?: number }>).detail;
      if (detail && typeof detail.count === "number") setCount(detail.count);
      else void load();
    }
    window.addEventListener(B2B_CART_EVENT, onChanged);
    return () => window.removeEventListener(B2B_CART_EVENT, onChanged);
  }, [load]);

  return (
    <Link
      href="/b2b/cart"
      className="relative px-2 text-navy-800 hover:text-orange-600"
      aria-label={count && count > 0 ? `Bulk cart, ${count} items` : "Bulk cart"}
    >
      <ShoppingCart size={20} strokeWidth={1.75} />
      {count != null && count > 0 && (
        <span className="absolute -top-1 right-0 bg-orange-500 text-white text-[10px] font-extrabold rounded-pill px-1.5 min-w-[18px] text-center">
          {count}
        </span>
      )}
    </Link>
  );
}
