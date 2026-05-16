import { headers } from "next/headers";
import { requireAgent } from "@/features/agent/auth";
import { recentReferrals } from "@/features/agent/server";
import { ReferralCard } from "@/features/agent/components/ReferralCard";

export const dynamic = "force-dynamic";

export default async function AgentReferralsPage() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const referrals = await recentReferrals(auth.agent.user_id, 50);

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "tweekart.in";
  const protocol = h.get("x-forwarded-proto") ?? "https";
  const baseUrl = `${protocol}://${host}`;

  return (
    <div className="space-y-6">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Referrals</h1>
      <ReferralCard code={auth.agent.referral_code} baseUrl={baseUrl} />

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
          <h2 className="font-display font-extrabold text-base">All referred buyers</h2>
          <span className="text-[13px] text-ink-500">{referrals.length} total</span>
        </header>
        <table className="w-full text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Buyer</th>
              <th className="text-left px-4 py-2.5">Registered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {referrals.length === 0 && (
              <tr>
                <td colSpan={2} className="text-center py-6 text-sm text-ink-500">
                  No referred buyers yet — share the link above to get started.
                </td>
              </tr>
            )}
            {referrals.map(r => (
              <tr key={r.buyer_id}>
                <td className="px-4 py-2.5 text-[13px]">
                  <span className="font-semibold">Buyer</span>{" "}
                  <span className="font-mono text-[12px] text-ink-500">
                    {r.buyer_id.slice(0, 8)}…
                  </span>
                </td>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">
                  {new Date(r.registered_at).toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
