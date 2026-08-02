import Link from "next/link";
import { IndianRupee, Repeat, Heart, ShoppingBag, TrendingDown, type LucideIcon } from "lucide-react";
import { getBehaviorDashboard } from "@/features/admin/server";
import { rupees } from "@/lib/format";
import type { OrderStatus } from "@/features/orders/types";

export const dynamic = "force-dynamic";

const FUNNEL_ORDER: OrderStatus[] = ["pending_payment", "placed", "confirmed", "packed", "shipped", "delivered"];
const FUNNEL_LABEL: Record<OrderStatus, string> = {
  pending_payment: "Awaiting payment",
  placed: "Placed",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  rejected: "Rejected"
};

export default async function AdminBehaviorPage() {
  const data = await getBehaviorDashboard();

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Customer &amp; seller behavior</h1>
        <p className="text-sm text-ink-600 mt-1">
          Purchase patterns, wishlist conversion, seller performance, and where orders drop off.
        </p>
      </header>

      {/* Customer purchase behavior */}
      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Customer purchase behavior</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Kpi icon={IndianRupee} label="Avg. order value (90d)" value={rupees(data.customer.aov)} />
          <Kpi icon={Repeat} label="Repeat-customer rate" value={`${data.customer.repeat_rate_pct}%`} />
          <Kpi
            icon={ShoppingBag}
            label="Payment mix (90d)"
            value={`${data.customer.payment_mix.razorpay_pct}% online`}
            sub={`${data.customer.payment_mix.cod_pct}% COD`}
          />
        </div>

        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h3 className="font-display font-extrabold text-base mb-3">Top spenders (all-time)</h3>
          {data.customer.top_spenders.length === 0 ? (
            <p className="text-sm text-ink-500">No paid orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left pb-2">Customer</th>
                    <th className="text-right pb-2">Orders</th>
                    <th className="text-right pb-2">Spent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {data.customer.top_spenders.map(s => (
                    <tr key={s.user_id}>
                      <td className="py-2 font-semibold">{s.email ?? s.user_id.slice(0, 8) + "…"}</td>
                      <td className="py-2 text-right tabular-nums">{s.orders_count}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-success-700">{rupees(s.total_spent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Wishlist behavior */}
      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Wishlist behavior</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Kpi icon={Heart} label="Wishlist → purchase conversion" value={`${data.wishlist.conversion_pct}%`} />
        </div>
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h3 className="font-display font-extrabold text-base mb-3">Most-wishlisted products</h3>
          {data.wishlist.top_products.length === 0 ? (
            <p className="text-sm text-ink-500">No wishlist activity yet.</p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {data.wishlist.top_products.map(p => (
                <li key={p.product_id} className="py-2 flex items-center justify-between gap-3">
                  <Link href={`/products/${p.slug}`} className="text-sm font-semibold hover:text-orange-600 truncate">
                    {p.name}
                  </Link>
                  <span className="text-sm tabular-nums text-ink-600 shrink-0">{p.wishlist_count} saves</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Seller performance */}
      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Seller performance</h2>
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h3 className="font-display font-extrabold text-base mb-3">Revenue leaderboard (all-time)</h3>
          {data.sellers.leaderboard.length === 0 ? (
            <p className="text-sm text-ink-500">No paid orders with a seller yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left pb-2">Seller</th>
                    <th className="text-right pb-2">Orders</th>
                    <th className="text-right pb-2">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {data.sellers.leaderboard.map(s => (
                    <tr key={s.seller_id}>
                      <td className="py-2 font-semibold">{s.business_name}</td>
                      <td className="py-2 text-right tabular-nums">{s.orders_count}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-success-700">{rupees(s.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Order funnel / drop-off */}
      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Order funnel</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Kpi icon={TrendingDown} label="Checkout abandonment" value={`${data.funnel.abandonment_pct}%`} sub="orders stuck at pending payment" />
        </div>
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <div className="flex items-end gap-3 h-40" role="img" aria-label="Orders by status">
            {(() => {
              const max = Math.max(...FUNNEL_ORDER.map(s => data.funnel.by_status[s]), 1);
              return FUNNEL_ORDER.map(status => {
                const count = data.funnel.by_status[status];
                const pct = Math.max(4, Math.round((count / max) * 100));
                return (
                  <div key={status} className="flex-1 flex flex-col items-center justify-end gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold text-ink-700 tabular-nums">{count}</span>
                    <div className="w-full max-w-[48px] rounded-t bg-navy-700" style={{ height: `${pct}%` }} />
                    <span className="text-[10px] text-ink-500 text-center truncate w-full">{FUNNEL_LABEL[status]}</span>
                  </div>
                );
              });
            })()}
          </div>
          <p className="text-[12px] text-ink-500 mt-3">
            Cancelled: {data.funnel.by_status.cancelled} · Rejected: {data.funnel.by_status.rejected}
          </p>
        </div>
      </section>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, sub }: { icon: LucideIcon; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
        <Icon size={14} strokeWidth={1.75} />
        {label}
      </div>
      <div className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      {sub && <div className="text-[12px] text-ink-500 mt-1">{sub}</div>}
    </div>
  );
}
