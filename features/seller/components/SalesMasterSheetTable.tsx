import Link from "next/link";
import { ImageOff, Receipt } from "lucide-react";
import { rupees } from "@/lib/format";
import type { SellerSaleRow } from "../salesMasterSheet";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

function ChannelBadge({ channel }: { channel: SellerSaleRow["channel"] }) {
  return (
    <span
      className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
        channel === "b2c" ? "bg-navy-800/10 text-navy-800" : "bg-orange-50 text-orange-700"
      }`}
    >
      {channel.toUpperCase()}
    </span>
  );
}

function ProductCell({ r }: { r: SellerSaleRow }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <span className="block w-11 h-11 rounded-md border border-ink-100 bg-white overflow-hidden shrink-0 flex items-center justify-center">
        {r.product_image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.product_image} alt="" className="w-full h-full object-cover" loading="lazy" />
        ) : (
          <ImageOff size={16} className="text-ink-300" />
        )}
      </span>
      <div className="min-w-0">
        <div className="font-semibold text-ink-900 truncate max-w-[220px]">{r.product_name}</div>
        <div className="text-[11px] text-ink-500 capitalize">{r.product_condition}</div>
      </div>
    </div>
  );
}

// Name + shipping address ONLY — no email, no phone. This is the seller's
// own sales log, not the admin one; a seller needs to know who/where to
// ship to, nothing more.
function CustomerCell({ r }: { r: SellerSaleRow }) {
  const a = r.shipping_address;
  if (!r.customer_name && !a) return <span className="text-ink-400">—</span>;
  return (
    <div className="text-[12.5px] leading-snug">
      {r.customer_name && <div className="font-semibold">{r.customer_name}</div>}
      {a && (
        <div className="text-ink-500">
          {[a.line1, a.line2].filter(Boolean).join(", ")}
          {(a.line1 || a.line2) && <br />}
          {[a.city, a.state].filter(Boolean).join(", ")} {a.pincode ?? ""}
        </div>
      )}
    </div>
  );
}

function InvoiceLink({ r }: { r: SellerSaleRow }) {
  return (
    <Link
      href={`/seller/sales/orders/${r.order_id}/invoice?channel=${r.channel}`}
      className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 whitespace-nowrap"
    >
      <Receipt size={13} strokeWidth={1.75} /> Invoice
    </Link>
  );
}

export function SalesMasterSheetTable({ rows }: { rows: SellerSaleRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No sales match these filters.
      </div>
    );
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={r.id}>
            <DataCardHeader trailing={<ChannelBadge channel={r.channel} />}>
              <ProductCell r={r} />
            </DataCardHeader>
            <DataCardRow label="Order"><span className="font-mono text-[12px]">{r.order_no}</span></DataCardRow>
            <DataCardRow label="Sold">{new Date(r.sold_at).toLocaleString("en-IN")}</DataCardRow>
            <DataCardRow label="Customer"><CustomerCell r={r} /></DataCardRow>
            <DataCardRow label="Qty">{r.qty}</DataCardRow>
            <DataCardRow label="Billing price"><span className="font-bold text-navy-800">{rupees(r.billing_price)}</span></DataCardRow>
            <DataCardRow label="Platform charge">{rupees(r.platform_charge)}</DataCardRow>
            <DataCardRow label="Net to you"><span className="font-bold text-success-700">{rupees(r.net_to_seller)}</span></DataCardRow>
            <DataCardActions><InvoiceLink r={r} /></DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[1300px] text-sm">
          <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2.5">Sold</th>
              <th className="text-left px-4 py-2.5">Order</th>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">Channel</th>
              <th className="text-left px-4 py-2.5">Customer</th>
              <th className="text-right px-4 py-2.5">Qty</th>
              <th className="text-right px-4 py-2.5">Billing price</th>
              <th className="text-right px-4 py-2.5">Platform charge</th>
              <th className="text-right px-4 py-2.5">Net to you</th>
              <th className="text-right px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r.id}>
                <td className="px-4 py-3 whitespace-nowrap text-ink-600 text-[12.5px]">
                  {new Date(r.sold_at).toLocaleDateString("en-IN")}
                  <div className="text-[11px] text-ink-400">{new Date(r.sold_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                </td>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-600">{r.order_no}</td>
                <td className="px-4 py-3"><ProductCell r={r} /></td>
                <td className="px-4 py-3"><ChannelBadge channel={r.channel} /></td>
                <td className="px-4 py-3"><CustomerCell r={r} /></td>
                <td className="px-4 py-3 text-right" style={tnum}>{r.qty}</td>
                <td className="px-4 py-3 text-right font-bold text-navy-800" style={tnum}>{rupees(r.billing_price)}</td>
                <td className="px-4 py-3 text-right" style={tnum}>{rupees(r.platform_charge)}</td>
                <td className="px-4 py-3 text-right font-bold text-success-700" style={tnum}>{rupees(r.net_to_seller)}</td>
                <td className="px-4 py-3 text-right"><InvoiceLink r={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
