"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { B2BCheckoutStepper } from "@/features/b2b/components/B2BCheckoutStepper";
import { B2BCartReview } from "@/features/b2b/components/B2BCartReview";
import { B2BOrderSummary } from "@/features/b2b/components/B2BOrderSummary";
import { BankTransferStep } from "@/features/b2b/components/BankTransferStep";
import { AddressStep } from "@/features/checkout/AddressStep";
import type { B2BCart } from "@/features/b2b/types";

// Reasons map to the RPC exceptions raised by place_b2b_order
// (see lib/supabase/migrations/004_b2b_checkout_hardening.sql). The reason
// is the colon prefix only — features/b2b/checkout.ts strips the uuid suffix.
const B2B_CHECKOUT_ERROR_COPY: Record<string, string> = {
  cart_invalid:        "Cart has issues — review above and try again",
  cart_empty:          "Your cart is empty.",
  unavailable:         "An item in your cart is no longer available. Refresh the cart and try again.",
  not_b2b:             "An item is no longer offered for B2B.",
  insufficient_stock:  "One of the items doesn't have enough stock for your quantity.",
  below_moq:           "An item is below its minimum order quantity. Increase the qty.",
  no_matching_tier:    "No price tier matches one of your quantities. Adjust the qty to match a tier band.",
  address_not_found:   "We can't find the selected delivery address.",
  not_authenticated:   "Please sign in to continue."
};

export default function B2BCheckoutPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [cart, setCart] = useState<B2BCart | null>(null);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNo, setOrderNo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/b2b/cart");
    if (res.ok) setCart(await res.json());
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

  async function placeOrder() {
    if (!addressId) return;
    setError(null);
    setPending(true);
    const res = await fetch("/api/b2b/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address_id: addressId })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      await refresh();
      setError(B2B_CHECKOUT_ERROR_COPY[data.reason] ?? "Couldn't create your order");
      return;
    }
    setOrderId(data.order.id);
    setOrderNo(data.order.order_no);
    setStep(3);
  }

  return (
    <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
      <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-7">
        <Link
          href="/b2b"
          className="text-[13px] font-semibold text-ink-600 hover:text-b2b-500 inline-flex items-center gap-1 mb-3.5"
        >
          <ArrowLeft size={14} strokeWidth={1.75} /> Back to B2B portal
        </Link>

        <div className="flex items-center gap-2 mb-2">
          <span className="bg-b2b-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-pill">B2B</span>
          <span className="text-[13px] text-ink-500">Bulk order with tier pricing</span>
        </div>

        <B2BCheckoutStepper step={step === 1 ? 1 : step === 2 ? 2 : 3} />

        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-7 items-start">
          <div className="space-y-5">
            {error && (
              <div className="bg-danger-50 border border-danger-100 text-danger-700 text-sm font-semibold rounded-md px-4 py-3">
                {error}
              </div>
            )}

            {step === 1 && cart && (
              <B2BCartReview cart={cart} onSetQty={setQty} onContinue={() => setStep(2)} />
            )}

            {step === 2 && (
              <>
                <AddressStep
                  selectedId={addressId}
                  onSelect={setAddressId}
                  onContinue={placeOrder}
                  items={cart?.lines.map(l => ({ product_id: l.product_id, qty: l.qty }))}
                />
                {pending && (
                  <p className="text-[13px] text-ink-500 font-semibold">Creating your order…</p>
                )}
              </>
            )}

            {step === 3 && orderId && orderNo && cart && (
              <BankTransferStep
                orderId={orderId}
                orderNo={orderNo}
                total={cart.totals.total}
                onBack={() => setStep(2)}
                onSubmitted={() => router.replace(`/b2b/orders/${orderId}/submitted`)}
              />
            )}
          </div>

          {cart && <B2BOrderSummary cart={cart} />}
        </div>
      </div>
    </main>
  );
}
