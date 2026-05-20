"use client";
import { useEffect, useState } from "react";
import { Store, Package } from "lucide-react";
import { rupees } from "@/lib/format";

type Signup = { seller_id: string; business_name: string; registered_at: string };
type Order = {
  order_id: string;
  order_no: string;
  seller_id: string;
  business_name: string;
  amount: number;
  coins_earned: number;
  status: "pending" | "confirmed";
  placed_at: string;
};

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.floor(h / 24)} days ago`;
}

export function ActivityFeed() {
  const [data, setData] = useState<{ signups: Signup[]; orders: Order[] } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/agent/activity");
      const json = await res.json();
      setData({ signups: json.signups ?? [], orders: json.orders ?? [] });
    })();
  }, []);

  return (
    <section className="grid md:grid-cols-2 gap-5">
      <div className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Store size={18} strokeWidth={1.75} className="text-orange-600" />
          Recent seller signups
        </h2>
        <ul className="divide-y divide-ink-100 mt-3">
          {data && data.signups.length === 0 && (
            <li className="py-4 text-sm text-ink-500">No seller signups yet.</li>
          )}
          {data?.signups.map(s => (
            <li key={s.seller_id} className="py-2.5 flex justify-between items-center text-sm">
              <span className="font-semibold text-ink-800">{s.business_name}</span>
              <span className="text-[12px] text-ink-500">{timeAgo(s.registered_at)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Package size={18} strokeWidth={1.75} className="text-orange-600" />
          Recent orders from referred sellers
        </h2>
        <ul className="divide-y divide-ink-100 mt-3">
          {data && data.orders.length === 0 && (
            <li className="py-4 text-sm text-ink-500">No referred-seller orders yet.</li>
          )}
          {data?.orders.map(o => (
            <li key={`${o.order_id}-${o.seller_id}`} className="py-2.5 flex justify-between items-center text-sm">
              <div>
                <div className="font-semibold text-ink-800">{o.business_name}</div>
                <div className="text-[12px] text-ink-500">
                  <span className="font-mono">{o.order_no}</span>
                  <span className="ml-2">{rupees(o.amount)}</span>
                </div>
              </div>
              <div className="text-right">
                <div
                  className={`text-[12px] font-bold ${
                    o.status === "confirmed" ? "text-success-700" : "text-warning-700"
                  }`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {o.status === "confirmed" ? "+" : "~"}
                  {o.coins_earned.toLocaleString("en-IN")} coins
                </div>
                <div className="text-[11px] text-ink-500 capitalize">{o.status}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
