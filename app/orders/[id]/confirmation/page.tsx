import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Check } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { CartProvider } from "@/features/cart/CartProvider";
import { getAuthUserId, getOrder } from "@/features/checkout/server";
import { rupees, variantSummary } from "@/lib/format";
import { ConfirmationGuard } from "./guard";

export const dynamic = "force-dynamic";

export default async function OrderConfirmationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getAuthUserId();
  if (!userId) redirect("/login?next=/account/orders");

  const order = await getOrder(userId, id);
  if (!order) notFound();

  const eta = order.estimated_delivery_at
    ? new Date(order.estimated_delivery_at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })
    : "in 2–4 business days";

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <ConfirmationGuard />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[720px] mx-auto px-4 md:px-6 py-10">
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
            <div className="w-16 h-16 rounded-pill bg-success-50 text-success-600 flex items-center justify-center mx-auto mb-4">
              <Check size={32} strokeWidth={2.5} />
            </div>
            <h1 className="font-display font-extrabold text-3xl tracking-tight">
              {order.payment_method === "cod" ? "Order placed. Pay on delivery." : "Order placed. We've got it from here."}
            </h1>
            <p className="text-ink-600 text-sm mt-2">
              {order.payment_method === "cod"
                ? "We'll confirm with the seller and ship soon."
                : "Payment received — you'll get a receipt by email."}
            </p>
            <p className="font-mono text-[13px] text-ink-500 mt-1">Order · {order.order_no}</p>
            <p className="text-[13px] text-ink-600 mt-3">
              Estimated delivery <b className="text-ink-900">{eta}</b>
            </p>
          </div>

          <section className="bg-white border border-ink-200 rounded-xl p-6 mt-5">
            <h2 className="font-display font-extrabold text-lg mb-3">Items</h2>
            <ul className="divide-y divide-ink-100">
              {order.items.map(it => {
                const variant = variantSummary(it.variant_attributes);
                return (
                  // Two sizes of one product are two lines sharing a product_id.
                  <li
                    key={`${it.product_id}|${variant ?? ""}`}
                    className="flex items-center gap-4 justify-between py-3 text-sm"
                  >
                    {it.image && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={it.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-ink-100 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{it.name}</div>
                      {/* The size is the first thing a customer re-checks on a
                          confirmation — surface it above the fine print. */}
                      {variant && <div className="text-[12px] font-semibold text-ink-700">{variant}</div>}
                      <div className="text-[12px] text-ink-500">
                        {it.brand ? `${it.brand} · ` : ""}
                        {it.condition === "refurbished" ? "Refurbished" : "New"}
                      </div>
                      <div className="text-[12px] text-ink-500" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {rupees(it.unit_price)} × {it.qty}
                      </div>
                    </div>
                    <div className="font-bold shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {rupees(it.line_total)}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-ink-100 mt-3 pt-3 flex justify-between items-baseline">
              <span className="font-bold text-[15px]">Total paid</span>
              <span
                className="font-display font-extrabold text-success-600 text-2xl"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {rupees(order.totals.total)}
              </span>
            </div>
          </section>

          <div className="flex flex-wrap gap-3 justify-center mt-6">
            <Link
              href={`/account/orders/${order.id}`}
              className="h-12 px-5 inline-flex items-center rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
              prefetch={false}
            >
              View order details
            </Link>
            <Link
              href={`/orders/${order.id}/invoice`}
              className="h-12 px-5 inline-flex items-center rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
              prefetch={false}
            >
              Download invoice
            </Link>
            <Link
              href="/products"
              className="h-12 px-5 inline-flex items-center rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600"
            >
              Continue shopping
            </Link>
          </div>
        </div>
      </main>
      <StorefrontFooter />
    </CartProvider>
  );
}
