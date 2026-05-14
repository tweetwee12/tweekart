"use client";
import { useEffect, useState } from "react";
import { UserPlus, Package } from "lucide-react";
import { rupees } from "@/lib/format";
import type { ReferralRegistration, ReferredOrder } from "../types";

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
  const [data, setData] = useState<{ referrals: ReferralRegistration[]; orders: ReferredOrder[] } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/agent/activity");
      const json = await res.json();
      setData({ referrals: json.referrals ?? [], orders: json.orders ?? [] });
    })();
  }, []);

  return (
    <section className="grid md:grid-cols-2 gap-5">
      <div className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <UserPlus size={18} strokeWidth={1.75} className="text-orange-600" />
          Recent referrals
        </h2>
        <ul className="divide-y divide-ink-100 mt-3">
          {data && data.referrals.length === 0 && (
            <li className="py-4 text-sm text-ink-500">No referrals yet.</li>
          )}
          {data?.referrals.map(r => (
            <li key={r.buyer_id} className="py-2.5 flex justify-between items-center text-sm">
              <span className="font-mono text-[12px] text-ink-700">{r.buyer_id.slice(0, 8)}…</span>
              <span className="text-[12px] text-ink-500">{timeAgo(r.registered_at)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Package size={18} strokeWidth={1.75} className="text-orange-600" />
          Recent orders from referred buyers
        </h2>
        <ul className="divide-y divide-ink-100 mt-3">
          {data && data.orders.length === 0 && (
            <li className="py-4 text-sm text-ink-500">No referred orders yet.</li>
          )}
          {data?.orders.map(o => (
            <li key={o.order_id} className="py-2.5 flex justify-between items-center text-sm">
              <div>
                <span className="font-mono text-[12px] text-ink-700">{o.order_no}</span>
                <span className="text-[12px] text-ink-500 ml-2">{rupees(o.amount)}</span>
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
