import Link from "next/link";
import { requireAgent } from "@/features/agent/auth";
import { listReferredSellers } from "@/features/agent/server";

export const dynamic = "force-dynamic";

function inr(n: number) {
  return `₹${(n ?? 0).toLocaleString("en-IN")}`;
}

export default async function AgentReferredSellersPage() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const sellers = await listReferredSellers(auth.agent.user_id);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Referred sellers</h1>
        <p className="text-sm text-ink-600 mt-1">
          Sellers signed up using your referral code. You can edit their listings — changes go live
          immediately and are audit-logged.
        </p>
      </header>

      <section className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
          <h2 className="font-display font-extrabold text-base">All referred sellers</h2>
          <span className="text-[13px] text-ink-500">{sellers.length} total</span>
        </header>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Business</th>
              <th className="text-right px-4 py-2.5">Products</th>
              <th className="text-right px-4 py-2.5">B2B orders</th>
              <th className="text-right px-4 py-2.5">Items sold</th>
              <th className="text-right px-4 py-2.5">Earnings</th>
              <th className="text-left px-4 py-2.5">Joined</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {sellers.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-6 text-sm text-ink-500">
                  No sellers have signed up with your code yet.
                </td>
              </tr>
            )}
            {sellers.map(s => (
              <tr key={s.seller_id}>
                <td className="px-4 py-2.5 text-[13px] font-semibold text-ink-800">{s.business_name}</td>
                <td className="px-4 py-2.5 text-[13px] text-right">{s.total_products}</td>
                <td className="px-4 py-2.5 text-[13px] text-right">{s.total_b2b_orders}</td>
                <td className="px-4 py-2.5 text-[13px] text-right">{s.total_items_sold}</td>
                <td className="px-4 py-2.5 text-[13px] text-right font-semibold">{inr(s.earnings_credited)}</td>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">
                  {new Date(s.registered_at).toLocaleDateString("en-IN")}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Link
                    href={`/agent/sellers/${s.seller_id}`}
                    className="text-[13px] font-bold text-orange-600 hover:text-orange-700"
                  >
                    Manage products →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
