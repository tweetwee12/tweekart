"use client";
import { useState } from "react";
import Link from "next/link";
import { Loader2, PackageSearch, Store } from "lucide-react";
import { TrackingTimeline } from "@/features/shipping/components/TrackingTimeline";
import type { PublicTrackedOrder } from "@/features/orders/track";

const STATUS_BADGE: Record<string, string> = {
  pending_payment: "bg-warning-50 text-warning-700",
  placed: "bg-warning-50 text-warning-700",
  confirmed: "bg-orange-50 text-orange-700",
  packed: "bg-orange-50 text-orange-700",
  shipped: "bg-navy-50 text-navy-800",
  delivered: "bg-success-50 text-success-700",
  cancelled: "bg-danger-50 text-danger-700"
};

/** What is happening before the courier's own updates say it better. */
const PARCEL_NOTE: Record<string, string> = {
  pending_payment: "Waiting for payment.",
  placed: "Waiting for the seller to accept the order.",
  confirmed: "The seller has accepted the order and is packing it.",
  packed: "Packed and ready. Ekart will collect it from the seller.",
  shipped: "On its way with Ekart.",
  cancelled: "This order was cancelled."
};

/**
 * Order number + delivery phone → the order's parcels and their Ekart
 * timelines, for someone who is not signed in. The API answers "not found"
 * for any mismatch, so the message never says which field was wrong.
 */
export function TrackOrderForm({ initialOrderNo = "" }: { initialOrderNo?: string }) {
  const [orderNo, setOrderNo] = useState(initialOrderNo);
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicTrackedOrder | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/track-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_no: orderNo, phone })
      });
      const data = await res.json().catch(() => ({ ok: false }));
      if (data.ok) {
        setOrder(data.order as PublicTrackedOrder);
      } else {
        setOrder(null);
        setError(
          res.status === 429
            ? "Too many attempts. Please try again in a few minutes."
            : "We couldn't find an order with that number and phone number. Check both and try again."
        );
      }
    } catch {
      setError("Couldn't reach Tweekart. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="bg-white border border-ink-200 rounded-xl p-5 md:p-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">Order number</span>
            <input
              value={orderNo}
              onChange={e => setOrderNo(e.target.value)}
              placeholder="TK-1234-5678"
              autoComplete="off"
              required
              className="mt-1.5 w-full h-11 px-3 border border-ink-300 rounded-md text-sm font-mono uppercase outline-none focus:border-orange-500"
            />
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-ink-700">Phone number on the order</span>
            <input
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
              inputMode="tel"
              autoComplete="tel"
              required
              className="mt-1.5 w-full h-11 px-3 border border-ink-300 rounded-md text-sm outline-none focus:border-orange-500"
            />
          </label>
        </div>
        <p className="text-[12px] text-ink-500">
          The order number is in your order confirmation. Use the phone number the order is being delivered to.
        </p>
        <button
          type="submit"
          disabled={pending}
          className="h-11 px-5 inline-flex items-center justify-center gap-2 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? <Loader2 size={16} className="animate-spin" /> : <PackageSearch size={16} strokeWidth={1.75} />}
          {pending ? "Finding your order…" : "Track order"}
        </button>
        {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
      </form>

      {order && (
        <section className="bg-white border border-ink-200 rounded-xl p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="font-bold font-mono">{order.order_no}</div>
              {order.placed_at && (
                <div className="text-[12px] text-ink-500">
                  Placed {new Date(order.placed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                </div>
              )}
            </div>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill capitalize ${STATUS_BADGE[order.status] ?? "bg-ink-100 text-ink-700"}`}>
              {order.status.replace(/_/g, " ")}
            </span>
          </div>
          {order.parcels.length > 1 && (
            <p className="text-[12px] text-ink-500 mt-2">
              Items from different sellers ship separately and may arrive on different days.
            </p>
          )}
          <ul className="mt-4 space-y-3">
            {order.parcels.map((p, i) => (
              <li key={i} className="border border-ink-200 rounded-lg p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink-900 inline-flex items-center gap-1.5">
                      <Store size={13} strokeWidth={1.75} className="text-ink-400 shrink-0" />
                      {order.parcels.length > 1 ? `Parcel ${i + 1} · ` : ""}
                      {p.seller_name}
                    </div>
                    <div className="text-[12px] text-ink-500 mt-0.5 line-clamp-2">{p.item_names.join(", ")}</div>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-pill capitalize ${STATUS_BADGE[p.status] ?? "bg-ink-100 text-ink-700"}`}>
                    {p.status.replace(/_/g, " ")}
                  </span>
                </div>
                {PARCEL_NOTE[p.status] && !p.tracking?.events.some(e => e.source === "ekart") && (
                  <p className="mt-2 text-[12px] text-ink-600">{PARCEL_NOTE[p.status]}</p>
                )}
                {p.tracking && (
                  <div className="mt-3 pt-3 border-t border-ink-100">
                    <TrackingTimeline tracking={p.tracking} showEtd={p.status !== "delivered"} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-[13px] text-ink-600">
        Have an account?{" "}
        <Link href="/account/orders" className="font-semibold text-orange-600 hover:text-orange-700">
          See all your orders
        </Link>
      </p>
    </div>
  );
}
