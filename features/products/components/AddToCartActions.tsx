"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShoppingCart } from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";

export function AddToCartActions({
  productId,
  variantId,
  inStock,
  maxQty
}: {
  productId: string;
  // Selected variant, if this product has any (features/products/components/VariantPicker).
  variantId?: string | null;
  inStock: boolean;
  maxQty: number;
}) {
  const [qty, setQty] = useState(1);
  const [pending, setPending] = useState(false);
  const { add, isAuth } = useCart();
  const router = useRouter();

  const disabled = !inStock || pending;
  const cap = Math.max(1, Math.min(maxQty, 10));

  async function addToCart() {
    setPending(true);
    try {
      await add(productId, qty, variantId ?? null);
    } finally {
      setPending(false);
    }
  }

  // Buy now is a direct single-product purchase — it never touches the cart.
  // Guests sign in first, then land back on the buy-now checkout.
  function buyNow() {
    const variantParam = variantId ? `&variant=${variantId}` : "";
    const target = `/checkout?buy_now=${productId}&qty=${qty}${variantParam}`;
    router.push(isAuth ? target : `/login?next=${encodeURIComponent(target)}`);
  }

  const addBtn = (className: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={addToCart}
      className={`px-5 py-3 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 transition-colors ${className}`}
    >
      <ShoppingCart size={16} strokeWidth={1.75} />
      {inStock ? "Add to cart" : "Out of stock"}
    </button>
  );

  const buyBtn = (className: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={buyNow}
      className={`px-5 py-3 rounded-md bg-navy-800 text-white text-sm font-semibold hover:bg-navy-900 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center transition-colors ${className}`}
    >
      Buy now
    </button>
  );

  return (
    <>
      {/* In-card row: quantity stepper (all sizes) + buttons (desktop only). */}
      <div className="flex items-center gap-2.5 mt-4">
        <div className="flex items-center border border-ink-300 rounded-md overflow-hidden h-11 shrink-0">
          <button
            type="button"
            onClick={() => setQty(q => Math.max(1, q - 1))}
            disabled={disabled}
            className="w-10 h-11 text-lg text-ink-600 disabled:opacity-50"
            aria-label="Decrease quantity"
          >
            −
          </button>
          <div className="w-9 text-center font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
            {qty}
          </div>
          <button
            type="button"
            onClick={() => setQty(q => Math.min(cap, q + 1))}
            disabled={disabled}
            className="w-10 h-11 text-lg text-ink-600 disabled:opacity-50"
            aria-label="Increase quantity"
          >
            +
          </button>
        </div>
        {addBtn("hidden md:inline-flex flex-1")}
        {buyBtn("hidden md:inline-flex flex-1")}
      </div>

      {/* Mobile: sticky app-style action bar pinned to the bottom of the screen. */}
      <div
        className="md:hidden fixed inset-x-0 bottom-0 z-40 flex items-center gap-2.5 bg-white border-t border-ink-200 px-4 pt-3 shadow-[0_-4px_16px_rgba(14,33,49,0.06)]"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
      >
        {addBtn("flex-1")}
        {buyBtn("flex-1")}
      </div>
    </>
  );
}
