"use client";

import { RETURN_REASON_LABEL } from "@/lib/return-reasons";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, XCircle, PackageCheck, Banknote, Loader2 } from "lucide-react";
import { rupees } from "@/lib/format";
import type { AdminReturnRow, ReturnStatus } from "@/features/admin/server";

const statusBadge: Record<ReturnStatus, string> = {
  requested: "bg-warning-50 text-warning-700",
  approved:  "bg-orange-50 text-orange-700",
  rejected:  "bg-danger-50 text-danger-700",
  received:  "bg-navy-50 text-navy-800",
  refunded:  "bg-success-50 text-success-700"
};

export function ReturnsWorkflow({ rows }: { rows: AdminReturnRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/returns/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...extra })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) alert(`Failed: ${out.message ?? out.reason ?? res.statusText}`);
      else startTransition(() => router.refresh());
    } finally { setBusyId(null); }
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        Nothing here.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {rows.map(r => {
        const busy = busyId === r.id;
        const orderTotal = r.order?.total ?? 0;
        return (
          <article
            key={r.id}
            className={`bg-white border border-ink-200 rounded-xl p-5 ${busy ? "opacity-50" : ""}`}
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[12px] text-ink-600">
                  {r.order ? (
                    <Link href={`/admin/orders?q=${r.order.order_no}`} className="font-semibold text-navy-800 hover:underline">
                      {r.order.order_no}
                    </Link>
                  ) : (
                    <span className="text-ink-500">deleted order</span>
                  )}
                  <span>·</span>
                  <span>{r.user_email ?? "—"}</span>
                  {r.order && (
                    <>
                      <span>·</span>
                      <span>order total {rupees(orderTotal)}</span>
                    </>
                  )}
                </div>
                <div className="text-[11px] text-ink-500 mt-0.5">
                  Filed {new Date(r.created_at).toLocaleString("en-IN")}
                </div>
              </div>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status]}`}>
                {r.status}
              </span>
            </header>

            <div className="mt-3 text-sm">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Buyer reason</div>
              {r.reason_code && (
                <p className="font-semibold text-ink-900 mt-1">
                  {RETURN_REASON_LABEL[r.reason_code] ?? r.reason_code}
                  {r.resolution && <span className="font-normal text-ink-600"> · wants a {r.resolution}</span>}
                </p>
              )}
              {r.reason && <p className="text-ink-800 whitespace-pre-wrap mt-1">{r.reason}</p>}
            </div>

            <div className="mt-3 text-sm">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Items</div>
              <p className="text-ink-800 mt-1">
                {r.items
                  ? r.items.map(i => `${i.name}${i.variant ? ` (${i.variant})` : ""} × ${i.qty}`).join(", ")
                  : "Whole order"}
              </p>
            </div>

            {r.photo_urls.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {r.photo_urls.map((u, i) => (
                  <a key={i} href={u} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt={`Evidence photo ${i + 1}`} className="w-20 h-20 rounded-md object-cover border border-ink-200" />
                  </a>
                ))}
              </div>
            )}

            {r.payment_method === "cod" && (
              <p className="mt-3 text-[13px]">
                <span className="text-ink-500">Cash on delivery — refund to UPI: </span>
                <span className="font-mono font-bold">{r.refund_upi ?? "not given"}</span>
              </p>
            )}

            {r.reviewer_note && (
              <div className="mt-3 text-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Reviewer note</div>
                <p className="text-ink-700 whitespace-pre-wrap mt-1">{r.reviewer_note}</p>
              </div>
            )}

            {r.refund_amount != null && (
              <div className="mt-3 text-[13px]">
                <span className="text-ink-500">Refund amount: </span>
                <span className="font-bold text-success-700">{rupees(r.refund_amount)}</span>
              </div>
            )}

            <footer className="flex items-center justify-end gap-2 mt-4">
              {busy ? (
                <Loader2 size={16} className="animate-spin text-ink-500" />
              ) : r.status === "requested" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      // The returned goods after the coupon — not the order total, which
                      // also holds delivery and any items the customer is keeping.
                      const limit = r.refund_limit;
                      const amt = prompt(
                        limit != null
                          ? `Refund for the returned items, in ₹ (at most ${rupees(limit)} — the items after the coupon; delivery is not refunded with a return)`
                          : `Refund amount in ₹ (order total: ${rupees(orderTotal)})`,
                        String(limit ?? orderTotal)
                      );
                      if (amt == null) return;
                      const n = Number(amt);
                      if (!Number.isFinite(n) || n < 0) { alert("Invalid amount"); return; }
                      const note = prompt("Optional note for the buyer:") ?? "";
                      act(r.id, "approve", { refund_amount: n, note });
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-success-50 border border-success-200 text-success-700 text-[12px] font-bold hover:bg-success-100"
                  >
                    <CheckCircle2 size={14} strokeWidth={2} />
                    Approve return
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const note = prompt("Reason for rejecting the return?");
                      if (note && note.trim()) act(r.id, "reject", { note: note.trim() });
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50"
                  >
                    <XCircle size={14} strokeWidth={2} />
                    Reject
                  </button>
                </>
              ) : r.status === "approved" ? (
                <button
                  type="button"
                  onClick={() => {
                    // The return courier is the seller's on every return (policy):
                    // what it cost, per seller the goods go back to — defaulting to
                    // that parcel's forward courier rate. Blank or 0 = no charge.
                    const return_shipping: Array<{ seller_id: string; amount: number }> = [];
                    for (const p of r.return_parcels) {
                      const v = prompt(
                        `Return courier charge for ${p.seller_name}, in ₹ (the seller pays it; 0 for none)`,
                        String(p.courier_quote ?? 0)
                      );
                      if (v == null) return;
                      const n = Math.round(Number(v));
                      if (!Number.isFinite(n) || n < 0 || n > 10000) { alert("Enter whole rupees, 0 to 10,000"); return; }
                      if (n > 0) return_shipping.push({ seller_id: p.seller_id, amount: n });
                    }
                    const note = prompt("Optional warehouse note:") ?? "";
                    act(r.id, "receive", { note, return_shipping });
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-navy-50 border border-navy-200 text-navy-800 text-[12px] font-bold hover:bg-navy-100"
                >
                  <PackageCheck size={14} strokeWidth={2} />
                  Mark received
                </button>
              ) : r.status === "received" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (r.payment_method === "cod") {
                      // Cash on delivery: pay the UPI/bank first, then record the UTR.
                      const reference = prompt(
                        `Send ${rupees(r.refund_amount ?? 0)} to ${r.refund_upi ?? "the customer's UPI/bank"}, then enter the transfer reference (UTR):`
                      );
                      if (reference && reference.trim()) act(r.id, "refund", { reference: reference.trim() });
                      return;
                    }
                    if (!confirm(`Refund ${rupees(r.refund_amount ?? 0)} through Razorpay to the original payment method?`)) return;
                    act(r.id, "refund");
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-orange-500 text-white text-[12px] font-bold hover:bg-orange-600 shadow-orange"
                >
                  <Banknote size={14} strokeWidth={2} />
                  Issue refund
                </button>
              ) : (
                <span className="text-[12px] text-ink-500">No further actions.</span>
              )}
            </footer>
          </article>
        );
      })}
    </div>
  );
}
