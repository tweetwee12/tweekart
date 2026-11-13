"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Tag, X } from "lucide-react";
import { CheckoutStepper } from "@/features/checkout/CheckoutStepper";
import { AddressStep } from "@/features/checkout/AddressStep";
import { PaymentStep } from "@/features/checkout/PaymentStep";
import { CheckoutOrderSummary } from "@/features/checkout/OrderSummary";
import { IssuesPanel } from "@/features/checkout/IssuesPanel";
import { GstInvoiceFields, gstInvoicePayload, type GstInvoiceDraft } from "@/features/checkout/GstInvoiceFields";
import { openRazorpay } from "@/features/checkout/razorpay";
import type {
  CheckoutRevalidation,
  Order,
  OrderItem,
  PaymentMethod,
  RevalidationIssue
} from "@/features/orders/types";
import { rupees } from "@/lib/format";

type CartLineLite = {
  product_id: string;
  name: string;
  brand: string;
  condition: "new" | "refurbished";
  image: string | null;
  unit_price: number;
  qty: number;
  line_total: number;
  variant_attributes?: Record<string, string> | null;
};

function CheckoutInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const buyNowId = searchParams.get("buy_now");
  const buyNowVariantId = searchParams.get("variant");
  const buyNowQty = Math.max(1, Number(searchParams.get("qty")) || 1);
  const isBuyNow = !!buyNowId;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [reval, setReval] = useState<CheckoutRevalidation | null>(null);
  const [items, setItems] = useState<CartLineLite[]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [payment, setPayment] = useState<PaymentMethod>("razorpay");
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // Buy-now coupon: `couponCode` is the submitted code, `couponDraft` the input text.
  const [couponCode, setCouponCode] = useState("");
  const [couponDraft, setCouponDraft] = useState("");
  const [gstInvoice, setGstInvoice] = useState<GstInvoiceDraft>({ on: false, gstin: "", business_name: "" });
  // Changing address or payment method re-prices delivery (COD costs more).
  // Until the newest answer lands the total on screen is stale, so placing is
  // held; and an older answer arriving late must not overwrite a newer one.
  const [repricing, setRepricing] = useState(false);
  const revalSeq = useRef(0);

  const refreshReval = useCallback(async () => {
    const seq = ++revalSeq.current;
    const latest = () => seq === revalSeq.current;
    setRepricing(true);
    try {
      if (isBuyNow) {
        const revalRes = await fetch("/api/checkout/revalidate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            buy_now: { product_id: buyNowId, variant_id: buyNowVariantId, qty: buyNowQty },
            coupon_code: couponCode || null,
            address_id: addressId,
            payment_method: payment
          })
        }).then(r => r.json() as Promise<CheckoutRevalidation>);
        if (!latest()) return;
        setReval(revalRes);
        setItems(
          (revalRes.items ?? []).map(i => ({
            product_id: i.product_id,
            name: i.name,
            brand: i.brand ?? "",
            condition: i.condition,
            image: i.image,
            unit_price: i.unit_price,
            qty: i.qty,
            line_total: i.line_total,
            variant_attributes: i.variant_attributes ?? null
          }))
        );
        if (!revalRes.cod_eligible && payment === "cod") setPayment("razorpay");
        return;
      }

      const [revalRes, cartRes] = await Promise.all([
        // Delivery is the courier's rate to this address, and COD changes it.
        fetch("/api/checkout/revalidate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address_id: addressId, payment_method: payment })
        }).then(r => r.json() as Promise<CheckoutRevalidation>),
        fetch("/api/cart").then(r => r.json())
      ]);
      if (!latest()) return;
      setReval(revalRes);
      // Pull product names/images out of the cart for the right-rail summary.
      setItems(
        (cartRes.lines ?? [])
          .filter((l: { product?: unknown }) => !!l.product)
          .map((l: { product_id: string; qty: number; line_total: number; product: { name: string; brand: string; condition: "new" | "refurbished"; image: string | null; price: number; variant_attributes?: Record<string, string> | null } }) => ({
            product_id: l.product_id,
            name: l.product.name,
            brand: l.product.brand,
            condition: l.product.condition,
            image: l.product.image,
            unit_price: l.product.price,
            qty: l.qty,
            line_total: l.line_total,
            variant_attributes: l.product.variant_attributes ?? null
          }))
      );
      if (!revalRes.cod_eligible && payment === "cod") setPayment("razorpay");
    } finally {
      if (latest()) setRepricing(false);
    }
  }, [isBuyNow, buyNowId, buyNowVariantId, buyNowQty, couponCode, payment, addressId]);

  useEffect(() => {
    void refreshReval();
  }, [refreshReval]);

  const nameLookup = useMemo(() => {
    const m = new Map(items.map(i => [i.product_id, i.name]));
    return (id: string) => m.get(id) ?? "Item";
  }, [items]);

  const summaryItems: OrderItem[] = useMemo(
    () =>
      items.map(i => ({
        product_id: i.product_id,
        name: i.name,
        brand: i.brand,
        condition: i.condition,
        image: i.image,
        unit_price: i.unit_price,
        qty: i.qty,
        line_total: i.line_total,
        variant_attributes: i.variant_attributes
      })),
    [items]
  );

  const totals = reval?.totals ?? { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 };
  const issues: RevalidationIssue[] = reval?.issues ?? [];
  const appliedCoupon = reval?.coupon?.ok ? reval.coupon.applied : null;
  const couponError = reval?.coupon && !reval.coupon.ok ? reval.coupon.message : null;

  async function placeOrder() {
    if (!reval?.valid || !addressId) return;
    const gst = gstInvoicePayload(gstInvoice);
    if (!gst.ok) {
      setServerError(gst.message);
      return;
    }
    setPending(true);
    setServerError(null);

    const orderRes = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address_id: addressId,
        payment_method: payment,
        ...(gst.value ? { gst_invoice: gst.value } : {}),
        ...(isBuyNow
          ? { buy_now: { product_id: buyNowId, variant_id: buyNowVariantId, qty: buyNowQty }, coupon_code: couponCode || null }
          : {})
      })
    });
    const orderData = (await orderRes.json()) as
      | { ok: true; order: Order }
      | { ok: false; reason: string; issues?: RevalidationIssue[] };

    if (!orderData.ok) {
      setPending(false);
      if (orderData.reason === "cart_invalid" || orderData.reason === "cod_ineligible") {
        await refreshReval();
        setServerError("Some items changed — review the issues above and try again.");
      } else if (orderData.reason === "address_needs_alternate_phone") {
        setServerError("Add an alternate phone number to your delivery address to continue.");
      } else if (/^(gstin_|business_name_)/.test(orderData.reason)) {
        // The server's own check of the GST invoice details (same rules as the form).
        setServerError((orderData as { message?: string }).message ?? "Check your GSTIN and business name.");
      } else if (orderData.reason === "own_state_only") {
        await refreshReval();
        setServerError("Some sellers deliver only within their own state — see the items above.");
      } else {
        setServerError("Couldn't create your order. Please try again.");
      }
      return;
    }

    const order = orderData.order;

    if (payment === "cod") {
      const confirmRes = await fetch("/api/payments/cod/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: order.id })
      });
      const confirmData = await confirmRes.json();
      setPending(false);
      if (!confirmData.ok) {
        setServerError(confirmData.cod_reason ?? "Couldn't confirm COD order");
        return;
      }
      router.replace(`/orders/${order.id}/confirmation`);
      return;
    }

    // Razorpay flow.
    const createRes = await fetch("/api/payments/razorpay/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: order.id })
    });
    const create = (await createRes.json()) as {
      ok: boolean;
      key_id: string;
      rzp_order_id: string;
      amount: number;
      currency: string;
      order_no: string;
    };
    if (!create.ok) {
      setPending(false);
      setServerError("Couldn't start payment. Please try again.");
      return;
    }

    try {
      await openRazorpay({
        key_id: create.key_id,
        rzp_order_id: create.rzp_order_id,
        amount: create.amount,
        currency: create.currency,
        order_no: create.order_no,
        onSuccess: async resp => {
          const verifyRes = await fetch("/api/payments/razorpay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              order_id: order.id,
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature
            })
          });
          const verify = await verifyRes.json();
          setPending(false);
          if (verify.ok) {
            router.replace(`/orders/${order.id}/confirmation`);
          } else {
            setServerError(
              verify.reason === "order_expired"
                ? "This order expired before your payment reached us, so it wasn't placed. The payment is being refunded automatically — banks usually take 5–7 working days. Please place the order again."
                : "Payment couldn't be verified. If money was deducted it'll be refunded in 5–7 days."
            );
          }
        },
        onDismiss: () => setPending(false)
      });
    } catch {
      setPending(false);
      setServerError("Couldn't open the payment window.");
    }
  }

  return (
    <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
      <div className="max-w-[1200px] mx-auto px-4 md:px-6 pt-4 md:pt-7 pb-8">
        <Link
          href="/products"
          className="hidden md:inline-flex text-[13px] font-semibold text-ink-600 hover:text-orange-600 items-center gap-1 mb-3.5"
        >
          <ArrowLeft size={14} strokeWidth={1.75} /> Back to shopping
        </Link>

        <CheckoutStepper step={step} />

        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5 lg:gap-7 items-start">
          <div className="space-y-5 order-2 lg:order-1">
            <IssuesPanel issues={issues} lookup={nameLookup} />

            {step === 1 && (
              <section className="bg-white border border-ink-200 rounded-xl p-5 md:p-6">
                <h2 className="font-display font-extrabold text-lg mb-4">
                  {isBuyNow ? "Buy now" : "Review your cart"}
                </h2>
                {items.length === 0 ? (
                  <p className="text-sm text-ink-500">
                    {isBuyNow ? "This product is no longer available." : "Your cart is empty."}
                  </p>
                ) : (
                  <ul className="divide-y divide-ink-100">
                    {items.map(i => (
                      <li key={i.product_id} className="flex justify-between py-2.5 text-sm">
                        <span className="pr-3">
                          <span className="font-semibold">{i.name}</span>
                          {i.variant_attributes && (
                            <span className="block text-[12px] text-ink-500">
                              {Object.entries(i.variant_attributes).map(([k, v]) => `${k}: ${v}`).join(" · ")}
                            </span>
                          )}
                        </span>
                        <span className="text-ink-600 shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                          Qty {i.qty} · {rupees(i.line_total)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {isBuyNow && items.length > 0 && (
                  <div className="mt-4">
                    {appliedCoupon ? (
                      <div className="flex items-center gap-2 px-3.5 py-2.5 bg-success-50 rounded-md">
                        <Tag size={16} strokeWidth={1.75} className="text-success-700 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-success-800 truncate">{appliedCoupon.label}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setCouponCode(""); setCouponDraft(""); }}
                          aria-label="Remove coupon"
                          className="text-success-700 hover:text-success-900"
                        >
                          <X size={16} strokeWidth={2} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-orange-50 rounded-md">
                          <Tag size={16} strokeWidth={1.75} className="text-orange-600 shrink-0" />
                          <input
                            value={couponDraft}
                            onChange={e => setCouponDraft(e.target.value.toUpperCase())}
                            onKeyDown={e => { if (e.key === "Enter") setCouponCode(couponDraft.trim()); }}
                            placeholder="Coupon code · TWEEK40"
                            className="flex-1 bg-transparent outline-none text-[13px] font-ui placeholder:text-ink-500"
                            maxLength={32}
                          />
                          <button
                            type="button"
                            onClick={() => setCouponCode(couponDraft.trim())}
                            disabled={!couponDraft.trim()}
                            className="text-xs font-bold text-orange-600 hover:text-orange-700 disabled:opacity-50"
                          >
                            APPLY
                          </button>
                        </div>
                        {couponError && (
                          <p className="text-[12px] mt-1.5 font-semibold text-danger-700">{couponError}</p>
                        )}
                      </>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={!reval?.valid}
                  className="mt-5 h-12 px-5 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 hover:bg-orange-600 w-full md:w-auto"
                >
                  {reval?.valid ? "Continue to address" : "Resolve cart issues to continue"}
                  {reval?.valid && <ArrowRight size={16} strokeWidth={1.75} />}
                </button>
              </section>
            )}

            {step === 2 && (
              <AddressStep
                selectedId={addressId}
                onSelect={setAddressId}
                onContinue={() => setStep(3)}
                items={items.map(i => ({ product_id: i.product_id, qty: i.qty }))}
              />
            )}

            {step === 3 && (
              <>
                {serverError && (
                  <div className="bg-danger-50 border border-danger-100 text-danger-700 text-sm font-semibold rounded-md px-4 py-3">
                    {serverError}
                  </div>
                )}
                <GstInvoiceFields value={gstInvoice} onChange={setGstInvoice} />
                <PaymentStep
                  selected={payment}
                  onSelect={setPayment}
                  codEligible={reval?.cod_eligible ?? false}
                  codReason={reval?.cod_reason}
                  total={totals.total}
                  pending={pending}
                  updating={repricing}
                  onBack={() => setStep(2)}
                  onPlace={placeOrder}
                />
              </>
            )}
          </div>

          <CheckoutOrderSummary
            items={summaryItems}
            totals={totals}
            deliveryPending={reval?.delivery_pending ?? true}
            parcels={reval?.delivery_parcels ?? 0}
            taxSplit={reval?.tax_split}
            className="order-1 lg:order-2"
          />
        </div>
      </div>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]" />}>
      <CheckoutInner />
    </Suspense>
  );
}
