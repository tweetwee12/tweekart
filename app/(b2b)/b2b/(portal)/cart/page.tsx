"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { B2BCartReview } from "@/features/b2b/components/B2BCartReview";
import { B2BOrderSummary } from "@/features/b2b/components/B2BOrderSummary";
import type { B2BCart } from "@/features/b2b/types";

export default function B2BCartPage() {
  const router = useRouter();
  const [cart, setCart] = useState<B2BCart | null>(null);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/b2b/cart");
    if (r.ok) setCart(await r.json());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function setQty(productId: string, qty: number) {
    const res = await fetch("/api/b2b/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: productId, qty })
    });
    const data = await res.json();
    if (data.ok) setCart(data.cart);
  }

  return (
    <div className="space-y-5">
      <header className="flex items-baseline justify-between">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Bulk cart</h1>
        {cart?.can_checkout && (
          <button
            type="button"
            onClick={() => router.push("/b2b/checkout")}
            className="h-11 px-5 rounded-md bg-b2b-500 text-white font-semibold inline-flex items-center gap-2 hover:bg-navy-800"
          >
            Proceed to checkout
            <ArrowRight size={16} strokeWidth={1.75} />
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-6 items-start">
        <div>
          {cart ? (
            <B2BCartReview cart={cart} onSetQty={setQty} onContinue={() => router.push("/b2b/checkout")} />
          ) : (
            <div className="text-sm text-ink-500">Loading cart…</div>
          )}
        </div>
        {cart && cart.lines.length > 0 && <B2BOrderSummary cart={cart} />}
      </div>
    </div>
  );
}
