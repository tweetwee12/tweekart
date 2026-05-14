"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShoppingCart } from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";

export function AddToCartActions({
  productId,
  inStock,
  maxQty
}: {
  productId: string;
  inStock: boolean;
  maxQty: number;
}) {
  const [qty, setQty] = useState(1);
  const [pending, setPending] = useState(false);
  const { add } = useCart();
  const router = useRouter();

  const disabled = !inStock || pending;
  const cap = Math.max(1, Math.min(maxQty, 10));

  async function addAndMaybeCheckout(buyNow: boolean) {
    setPending(true);
    try {
      await add(productId, qty);
      if (buyNow) router.push("/checkout");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-2.5 mt-4">
      <div className="flex items-center border border-ink-300 rounded-md overflow-hidden h-11">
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
      <button
        type="button"
        disabled={disabled}
        onClick={() => addAndMaybeCheckout(false)}
        className="flex-1 h-13 px-5 py-3 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 transition-colors"
      >
        <ShoppingCart size={16} strokeWidth={1.75} />
        {inStock ? "Add to cart" : "Out of stock"}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => addAndMaybeCheckout(true)}
        className="flex-1 h-13 px-5 py-3 rounded-md bg-navy-800 text-white text-sm font-semibold hover:bg-navy-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        Buy now
      </button>
    </div>
  );
}
