"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { SaleDetail } from "@/features/admin/server/sales";
import { STATUS_LABEL } from "@/features/admin/sales-query";
import { variantSummary } from "@/lib/format";
import { Drawer, DrawerState, useDrawerData } from "./Drawer";
import { fmtDateTime, money } from "./format";
import { ChannelBadge, Figure, StatusBadge } from "./ui";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-4">
      <h3 className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-500 mb-2">{title}</h3>
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-[13px]">
      <span className="text-ink-500">{k}</span>
      <span className="text-ink-900 font-semibold text-right min-w-0 break-words">{v ?? "—"}</span>
    </div>
  );
}

function Action({ href, children, disabled, title }: { href: string; children: React.ReactNode; disabled?: boolean; title?: string }) {
  const cls = "h-9 px-3 inline-flex items-center gap-1.5 rounded-md border text-[12px] font-bold";
  if (disabled) {
    return (
      <span className={`${cls} border-ink-200 text-ink-300 cursor-not-allowed`} title={title}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} className={`${cls} border-ink-200 bg-white text-ink-700 hover:bg-ink-100`} target={href.startsWith("/orders/") ? "_blank" : undefined}>
      {children}
      <ExternalLink size={12} strokeWidth={2} />
    </Link>
  );
}

export function SaleDrawer({ sale, onClose }: { sale: { channel: "b2c" | "b2b"; id: string; order_no: string } | null; onClose: () => void }) {
  const url = sale ? `/api/admin/sales/orders/${sale.channel}/${sale.id}` : null;
  const { data: d, loading, error, retry } = useDrawerData<SaleDetail>(url);

  return (
    <Drawer open={!!sale} onClose={onClose} title={sale ? sale.order_no : "Sale"} subtitle={d ? fmtDateTime(d.sold_at) : undefined}>
      <DrawerState loading={loading} error={error} what="sale" retry={retry} />
      {d && <SaleBody d={d} />}
    </Drawer>
  );
}

function SaleBody({ d }: { d: SaleDetail }) {
  const m = d.money;
  const refunded = d.refunds.filter(r => r.status !== "failed");
  const sellerIds = Array.from(new Set(d.lines.map(l => l.seller_id).filter(Boolean))) as string[];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ChannelBadge channel={d.channel} />
        <StatusBadge value={d.order_status} />
        <StatusBadge value={d.payment_status} />
        {d.financial_status && <StatusBadge value={d.financial_status} />}
      </div>

      <div className="flex flex-wrap gap-2">
        <Action href={`/admin/orders/${d.id}${d.channel === "b2b" ? "?type=b2b" : ""}`}>View order</Action>
        {sellerIds.length === 1 && <Action href={`/admin/sellers/master-sheet/${sellerIds[0]}`}>View seller</Action>}
        <Action href={`/admin/customers${d.customer.email ? `?q=${encodeURIComponent(d.customer.email)}` : ""}`}>View customer</Action>
        <Action href="/admin/finance">{d.channel === "b2b" ? "View payment receipt" : "View payment"}</Action>
        {(d.refunds.length > 0 || d.returns.length > 0) && <Action href="/admin/returns">View refund</Action>}
        <Action href="/admin/finance">View payout</Action>
        <Action
          href={`/orders/${d.id}/invoice`}
          disabled={d.channel === "b2b"}
          title={d.channel === "b2b" ? "B2B invoices are issued from the buyer's portal" : undefined}
        >
          Download invoice
        </Action>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card title="Order">
          <Row k="Order ID" v={d.order_no} />
          <Row k="Placed" v={fmtDateTime(d.sold_at)} />
          <Row k="Order type" v={d.channel.toUpperCase()} />
          <Row k="Order status" v={STATUS_LABEL[d.order_status] ?? d.order_status} />
          {d.coupon && <Row k="Coupon" v={`${d.coupon.code} (−${money(d.coupon.discount)})`} />}
        </Card>
        <Card title="Customer">
          <Row k="Name" v={d.customer.name} />
          <Row k="Email" v={d.customer.email} />
          <Row k="Phone" v={d.customer.phone} />
          <Row k="Ship to" v={d.customer.address} />
        </Card>
        <Card title="Payment">
          <Row k="Method" v={STATUS_LABEL[d.payment_method] ?? d.payment_method} />
          <Row k="Status" v={STATUS_LABEL[d.payment_status] ?? d.payment_status} />
          {d.channel === "b2c" && d.payment_method === "razorpay" && (
            <>
              <Row k="Razorpay order" v={<span className="font-mono text-[12px]">{d.payment.razorpay_order_id ?? "—"}</span>} />
              <Row k="Razorpay payment" v={<span className="font-mono text-[12px]">{d.payment.razorpay_payment_id ?? "—"}</span>} />
            </>
          )}
          {d.channel === "b2b" && (
            <>
              <Row k="Receipt" v={d.payment.receipt_status ? STATUS_LABEL[d.payment.receipt_status] ?? d.payment.receipt_status.replace(/_/g, " ") : "None uploaded"} />
              <Row k="Verified" v={d.payment.verified_at ? fmtDateTime(d.payment.verified_at) : "Not yet"} />
            </>
          )}
        </Card>
        <Card title="Shipping">
          {d.parcels.length === 0 && <p className="text-[13px] text-ink-500">No parcels.</p>}
          {d.parcels.map(p => (
            <div key={p.seller_id} className="py-1 text-[13px] border-b border-ink-100 last:border-0">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-ink-900 truncate">{p.seller_name ?? "Seller"}</span>
                {p.status && <StatusBadge value={p.status} />}
              </div>
              <div className="text-ink-500 text-[12px]">
                {d.channel === "b2c" ? `Delivery charged ${money(p.delivery_fee)}` : "Freight settled with the buyer"}
                {p.awb && ` · ${p.courier ?? "Courier"} ${p.awb}`}
              </div>
            </div>
          ))}
        </Card>
      </div>

      <Card title="Products">
        <div className="overflow-x-auto -mx-1">
          <table className="w-full min-w-[520px] text-[13px]">
            <thead className="text-[11px] uppercase tracking-wider text-ink-500">
              <tr>
                <th className="text-left px-1 py-1.5">Product</th>
                <th className="text-left px-1 py-1.5">Seller</th>
                <th className="text-right px-1 py-1.5">Qty</th>
                <th className="text-right px-1 py-1.5">Unit price</th>
                <th className="text-right px-1 py-1.5">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {d.lines.map(l => (
                <tr key={l.id}>
                  <td className="px-1 py-1.5">
                    <div className="font-semibold text-ink-900">{l.name}</div>
                    <div className="text-[11px] text-ink-500">
                      {[variantSummary(l.variant), l.tier_label ? `Tier ${l.tier_label}` : null, l.commission_pct != null ? `${l.commission_pct}% commission` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </td>
                  <td className="px-1 py-1.5 text-ink-700">{l.seller_name ?? "—"}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">{l.qty}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums">
                    {money(l.unit_price)}
                    {l.list_price != null && l.list_price > l.unit_price && (
                      <div className="text-[11px] text-ink-500 line-through">{money(l.list_price)}</div>
                    )}
                  </td>
                  <td className="px-1 py-1.5 text-right tabular-nums font-semibold">{money(l.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Financial breakdown">
        <p className="text-[12px] text-ink-500 mb-2">
          From the values frozen on this order when it was placed — no current price, commission rate or tax setting is applied.
          Prices include GST.
        </p>
        <Figure
          label={d.channel === "b2b" ? "Retail value of these lines" : "Product subtotal at MRP"}
          value={m.list_subtotal == null ? "Not recorded" : money(m.list_subtotal)}
          muted={m.list_subtotal == null}
          sub={m.list_subtotal == null ? "Orders placed before list prices were captured at sale did not store them" : undefined}
        />
        <Figure
          label={d.channel === "b2b" ? "Tier pricing discount" : "Product discount"}
          value={m.product_discount == null ? "Not recorded" : m.product_discount ? `−${money(m.product_discount)}` : money(0)}
          muted={m.product_discount == null}
        />
        <Figure label="Product subtotal" value={money(m.subtotal)} />
        {d.channel === "b2c" && <Figure label="Coupon discount" value={m.coupon_discount ? `−${money(m.coupon_discount)}` : money(0)} />}
        <Figure label="Merchandise total" value={money(m.merchandise_total)} strong />
        <Figure label="Shipping" value={money(m.shipping)} />
        <Figure label="Tax (GST included in prices)" value={money(m.tax)} muted />
        <Figure label="Customer payable" value={money(m.customer_payable)} strong />

        <div className="h-3" />
        <Figure label="Platform commission" value={money(m.commission)} />
        {d.parcels.some(p => p.platform_fee > 0) && <Figure label="Platform fees" value={money(d.parcels.reduce((s, p) => s + p.platform_fee, 0))} />}
        {d.parcels.some(p => p.gst_on_fees > 0) && <Figure label="GST on commission & fees" value={money(d.parcels.reduce((s, p) => s + p.gst_on_fees, 0))} />}
        {d.channel === "b2c" && (
          <>
            <Figure label="TCS withheld (section 52)" value={money(d.parcels.reduce((s, p) => s + p.tcs, 0))} muted />
            <Figure label="TDS withheld (section 194-O)" value={money(d.parcels.reduce((s, p) => s + p.tds, 0))} muted />
            {d.parcels.some(p => p.seller_shipping > 0) && (
              <Figure label="Delivery paid by seller" value={money(d.parcels.reduce((s, p) => s + p.seller_shipping, 0))} muted />
            )}
          </>
        )}
        <Figure label="Seller earnings" value={money(m.seller_earnings)} sub={d.channel === "b2c" ? "Settlement after commission, fees and tax withheld" : "Line total less commission"} />
        <Figure
          label="Agent reward"
          value={d.agent ? `${d.agent.reward.toLocaleString("en-IN")} coins` : d.channel === "b2b" ? "No referring agent" : "Not applicable to B2C"}
          muted={!d.agent}
          sub={d.agent ? `${d.agent.name} · ${d.agent.code}${d.agent.reversed ? ` · ${d.agent.reversed} reversed` : ""}` : undefined}
        />
        <Figure label="Payment gateway fee" value="Not recorded" muted sub="Razorpay's fee is not stored on orders" />
        <Figure label="Refund amount" value={m.refunds ? `−${money(m.refunds)}` : money(0)} />

        <div className="mt-3 rounded-lg bg-ink-50 border border-ink-200 p-3">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-500 mb-1">Final financial position</div>
          <Figure label="Net sales" value={money(m.net_sales)} />
          <Figure
            label="Platform commission, after refunds"
            value={money(m.commission - m.commission_reversed)}
            sub={m.commission_reversed ? `${money(m.commission_reversed)} reversed by refunds` : undefined}
          />
          <Figure
            label="Seller earnings, after refunds"
            value={money(m.seller_earnings - m.earnings_reversed)}
            sub={m.earnings_reversed ? `${money(m.earnings_reversed)} reversed by refunds` : undefined}
          />
          {d.channel === "b2c" && (
            <Figure
              label="Seller ledger"
              value={
                d.parcels.length === 0
                  ? "—"
                  : `${d.parcels.filter(p => p.posted_at).length} of ${d.parcels.length} parcel${d.parcels.length === 1 ? "" : "s"} posted`
              }
              sub="A parcel posts once delivered and its return window has passed with no open return"
              muted
            />
          )}
        </div>
      </Card>

      {(refunded.length > 0 || d.returns.length > 0) && (
        <Card title="Refunds and returns">
          {d.refunds.map(r => (
            <div key={r.id} className="py-1.5 border-b border-ink-100 last:border-0 text-[13px]">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-ink-900 capitalize">{r.cause.replace(/_/g, " ")} refund</span>
                <span className="tabular-nums font-semibold">{money(r.amount)}</span>
              </div>
              <div className="text-[12px] text-ink-500">
                {r.method.toUpperCase()} · {r.status.replace(/_/g, " ")} · {fmtDateTime(r.created_at)}
                {r.reference && ` · ref ${r.reference}`}
              </div>
            </div>
          ))}
          {d.returns.map(r => (
            <div key={r.id} className="py-1.5 border-b border-ink-100 last:border-0 text-[13px]">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-ink-900">Return · {r.status}</span>
                <span className="tabular-nums">{r.refund_amount != null ? money(r.refund_amount) : "Amount not set"}</span>
              </div>
              <div className="text-[12px] text-ink-500">
                {r.reason} · {fmtDateTime(r.created_at)}
              </div>
            </div>
          ))}
          <p className="text-[12px] text-ink-500 mt-2">
            Cancellation refunds are not counted against sales: a cancelled order was never a sale. The original sale stays on
            record; each refund is its own entry.
          </p>
        </Card>
      )}
    </>
  );
}
