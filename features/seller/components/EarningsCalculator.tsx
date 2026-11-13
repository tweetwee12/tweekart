"use client";

import { useEffect, useState } from "react";
import { Calculator, Loader2 } from "lucide-react";
import { inr } from "@/features/finance/format";

type Estimate = {
  gross: number;
  taxable: number;
  product_gst: number;
  commission: number;
  commission_pct: number;
  platform_fee: number;
  gst_on_fees: number;
  shipping: number;
  tcs: number;
  tds: number;
  tds_pct: number;
  settlement: number;
  has_pan: boolean;
  /** No TDS while the seller's sales this financial year stay within ₹5 lakh (115). Absent from older servers. */
  tds_exempt?: boolean;
  /** The GST rate this listing will be sold at, and why (migration 103). */
  gst_pct?: number;
  gst_source?: string;
  shipping_note: string;
  buyer_delivery: { from: number; to: number } | null;
  rules: { product_gst_pct: number; commission_basis: "exclusive" | "inclusive"; fee_gst_pct: number; tcs_pct: number; tds_no_pan_pct: number; tds_pct: number };
};

// The seller earnings calculator on Add / Edit Product. Every figure comes
// from /api/finance/estimate — the same finance_breakdown() that settles real
// orders (migration 083) — so the page never does money arithmetic itself.
type Pkg = { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };

/** Why the listing carries the GST rate it does, in a seller's words. */
function gstReason(source: string | undefined): string | null {
  switch (source) {
    case "unregistered":
      return "You have no GSTIN, so no GST is charged on your sales.";
    case "composition":
      return "You are a composition taxpayer, so no GST is charged to the buyer.";
    case "slab":
      return "Clothing/footwear: 5% up to ₹2,500 a piece (before GST), 18% above it.";
    case "hsn_code":
    case "hsn_parent":
    case "hsn_chapter":
      return "The GST rate for this HSN code.";
    case "default":
      return "No GST rate is set for this HSN code yet, so 18% is assumed. Tweekart sets HSN rates; check your HSN code is right.";
    default:
      return null;
  }
}

export function EarningsCalculator({
  price,
  categorySlug,
  productId,
  pkg,
  hsn
}: {
  price: number;
  categorySlug: string | null;
  productId: string | null;
  pkg: Pkg;
  /** The HSN code as typed — decides the GST rate (migration 103). */
  hsn?: string | null;
}) {
  const { weight_kg, length_cm, width_cm, height_cm } = pkg;
  const [est, setEst] = useState<Estimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!(price > 0)) {
      setEst(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch("/api/finance/estimate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ price, category_slug: categorySlug, product_id: productId, hsn_code: hsn ?? null, weight_kg, length_cm, width_cm, height_cm }),
          signal: ctl.signal
        });
        const data = await res.json();
        if (res.ok && data.ok) setEst(data.estimate as Estimate);
        else setFailed(true);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setFailed(true);
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [price, categorySlug, productId, hsn, weight_kg, length_cm, width_cm, height_cm]);

  return (
    <div className="col-span-2 rounded-xl border border-ink-200 bg-ink-50/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator size={16} strokeWidth={1.75} className="text-orange-600" />
          <span className="font-display font-extrabold text-sm">What you get per sale</span>
        </div>
        {loading && <Loader2 size={14} className="animate-spin text-ink-500" />}
      </div>

      {!(price > 0) ? (
        <p className="text-[12px] text-ink-500 mt-2">Enter a price to see the platform charge, delivery and taxes cut from it, and what reaches your wallet.</p>
      ) : failed && !est ? (
        <p className="text-[12px] text-danger-700 mt-2">Could not calculate right now. Your listing is not affected.</p>
      ) : est ? (
        <>
          {!categorySlug && <p className="text-[12px] text-warning-700 font-semibold mt-2">Pick a category — the platform charge depends on it.</p>}
          <dl className="mt-3 space-y-1.5 text-[13px]">
            <Row label="Selling price (buyer pays, incl. GST)" value={inr(est.gross)} strong />
            <Row label={`Product value excl. GST`} value={inr(est.taxable)} muted />
            <Row label={`GST in the price (${est.gst_pct ?? est.rules.product_gst_pct}%)`} value={inr(est.product_gst)} muted />
            {gstReason(est.gst_source) && (
              <p className={`text-[11px] ${est.gst_source === "default" ? "text-warning-700 font-semibold" : "text-ink-500"}`}>
                {gstReason(est.gst_source)}
              </p>
            )}
            <div className="border-t border-ink-200 my-2" />
            <Row
              label={`Platform charge — ${est.commission_pct}% for this category${est.rules.commission_basis === "exclusive" ? ", on value excl. GST" : ""}`}
              value={inr(-est.commission)}
              strong
            />
            {est.platform_fee > 0 && <Row label="Fixed platform fee" value={inr(-est.platform_fee)} />}
            {est.gst_on_fees > 0 && <Row label={`GST on platform charge (${est.rules.fee_gst_pct}%)`} value={inr(-est.gst_on_fees)} />}
            <Row label={est.shipping > 0 ? "Delivery charge (you pay)" : "Delivery charge"} value={est.shipping > 0 ? inr(-est.shipping) : "Paid by buyer"} strong />
            <Row label={`GST TCS (${est.rules.tcs_pct}%)`} value={inr(-est.tcs)} />
            {est.tds_exempt ? (
              <Row label="Income-tax TDS — none while your sales this year stay under ₹5 lakh" value={inr(0)} />
            ) : (
              <Row label={`Income-tax TDS (${est.tds_pct}%${est.has_pan ? "" : ", no PAN"})`} value={inr(-est.tds)} />
            )}
            <div className="border-t border-ink-200 my-2" />
            <div className="flex items-baseline justify-between gap-3">
              <dt className="font-bold text-ink-900">You get in your wallet</dt>
              <dd className="font-display font-extrabold text-xl text-success-700 tabular-nums">{inr(est.settlement)}</dd>
            </div>
          </dl>
          <div className="mt-3 space-y-1 text-[11px] text-ink-500">
            <p>{est.shipping_note}{est.buyer_delivery && est.shipping === 0 ? ` Buyers pay about ₹${est.buyer_delivery.from}–₹${est.buyer_delivery.to} for delivery.` : ""}</p>
            {!est.has_pan && (
              <p className="text-warning-700 font-semibold">
                No PAN on your account, so TDS is {est.rules.tds_no_pan_pct}% instead of {est.rules.tds_pct}%. Add your PAN in Account to keep more of every sale.
              </p>
            )}
            <p>
              TCS and TDS are not lost: they are deposited against your GSTIN / PAN and you claim them back. If you are GST-registered, the GST in the price
              ({inr(est.product_gst)}) is yours to pay{est.gst_on_fees > 0 ? ", and the GST on the platform charge is input credit for you" : ""}.
            </p>
            <p>The platform charge is the rate Tweekart sets for this product&apos;s category. The wallet amount moves to your bank after delivery and the return window.</p>
            <p>This is an estimate before returns and adjustments, not profit — your product cost and packaging are not in it.</p>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-ink-500 mt-2">Calculating…</p>
      )}
    </div>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${muted ? "text-ink-500" : ""}`}>
      <dt className={strong ? "font-semibold text-ink-900" : ""}>{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-bold text-ink-900" : ""}`}>{value}</dd>
    </div>
  );
}
