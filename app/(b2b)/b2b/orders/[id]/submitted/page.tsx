import { notFound } from "next/navigation";
import Link from "next/link";
import { Clock, FileCheck, ShieldCheck } from "lucide-react";
import { rupees } from "@/lib/format";
import { requireB2BUser } from "@/features/b2b/auth";
import { getB2BOrder } from "@/features/b2b/checkout";
import { SubmittedGuard } from "./guard";

export const dynamic = "force-dynamic";

export default async function B2BSubmittedPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireB2BUser();
  if (!auth.ok) notFound();
  const { id } = await params;
  const order = await getB2BOrder(auth.userId, id);
  if (!order) notFound();

  return (
    <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
      <SubmittedGuard />
      <div className="max-w-[720px] mx-auto px-4 md:px-6 py-10">
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
          <div className="w-16 h-16 rounded-pill bg-b2b-50 text-b2b-500 flex items-center justify-center mx-auto mb-4">
            <FileCheck size={32} strokeWidth={1.75} />
          </div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Order submitted.</h1>
          <p className="text-ink-600 text-sm mt-2">
            We&apos;ve received your receipt. Our finance team will verify the payment and update you within
            <b className="text-ink-900"> 1–2 business days</b>.
          </p>
          <p className="font-mono text-[13px] text-ink-500 mt-1">Order · {order.order_no}</p>

          {/* Verifying-receipt status — locked vocabulary from the design system */}
          <div className="inline-flex items-center gap-2 mt-4 bg-warning-50 text-warning-700 text-[13px] font-bold px-3 py-1.5 rounded-pill">
            <Clock size={14} strokeWidth={1.75} />
            Verifying receipt
          </div>
        </div>

        {/* Pending-verification explainer — no delivery tracker yet */}
        <section className="bg-white border border-ink-200 rounded-xl p-6 mt-5">
          <h2 className="font-display font-extrabold text-lg mb-2">What happens next</h2>
          <ol className="space-y-3 text-sm text-ink-700">
            <li className="flex gap-3">
              <span className="w-6 h-6 rounded-pill bg-b2b-500 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                1
              </span>
              <div>
                <b>Finance reviews your receipt.</b>
                <div className="text-[13px] text-ink-600 mt-0.5">
                  We match the UTR to your bank-account beneficiary and verify the amount against your order total of {rupees(order.totals.total)}.
                </div>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="w-6 h-6 rounded-pill bg-ink-200 text-ink-600 text-xs font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <b>Order moves to fulfillment.</b>
                <div className="text-[13px] text-ink-600 mt-0.5">
                  Once verified, the seller is notified and we begin packing. You&apos;ll get tracking updates by email and on this page.
                </div>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="w-6 h-6 rounded-pill bg-ink-200 text-ink-600 text-xs font-extrabold flex items-center justify-center shrink-0">
                3
              </span>
              <div>
                <b>Shipped and delivered.</b>
                <div className="text-[13px] text-ink-600 mt-0.5">
                  Bulk orders ship via approved logistics partners. Estimated delivery is confirmed after verification.
                </div>
              </div>
            </li>
          </ol>
          <div className="flex gap-2.5 px-3.5 py-3 bg-success-50 rounded-md mt-5 text-[13px] text-success-700">
            <ShieldCheck size={18} strokeWidth={1.75} className="shrink-0" />
            <span>
              <b>Refund protection</b> — if verification fails, the amount is returned to your originating account in 5–7 business days.
            </span>
          </div>
        </section>

        <section className="bg-white border border-ink-200 rounded-xl p-6 mt-5">
          <h3 className="font-display font-extrabold text-base mb-3">Items</h3>
          <ul className="divide-y divide-ink-100">
            {order.items.map(it => (
              <li key={it.product_id} className="flex justify-between py-3 text-sm">
                <div className="pr-3">
                  <div className="font-semibold">{it.name}</div>
                  <div className="text-[12px] text-ink-500">
                    {it.brand} · Qty {it.qty} · tier {it.tier_label} · {rupees(it.unit_price)}/u
                  </div>
                </div>
                <div className="font-bold shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(it.line_total)}
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-ink-100 mt-3 pt-3 flex justify-between items-baseline">
            <span className="font-bold text-[15px]">Total</span>
            <span
              className="font-display font-extrabold text-b2b-500 text-2xl"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {rupees(order.totals.total)}
            </span>
          </div>
        </section>

        <div className="flex gap-3 justify-center mt-6">
          <Link
            href="/b2b/orders"
            className="h-12 px-5 inline-flex items-center rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
          >
            View B2B orders
          </Link>
          <Link
            href="/b2b"
            className="h-12 px-5 inline-flex items-center rounded-md bg-b2b-500 text-white font-semibold hover:bg-navy-800"
          >
            Back to B2B portal
          </Link>
        </div>
      </div>
    </main>
  );
}
