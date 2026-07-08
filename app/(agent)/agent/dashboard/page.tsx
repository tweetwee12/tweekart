import { headers } from "next/headers";
import { requireAgent } from "@/features/agent/auth";
import { getCoinSummary } from "@/features/agent/server";
import { BalanceCards } from "@/features/agent/components/BalanceCards";
import { ReferralCard } from "@/features/agent/components/ReferralCard";
import { ActivityFeed } from "@/features/agent/components/ActivityFeed";

export const dynamic = "force-dynamic";

export default async function AgentDashboard() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const summary = await getCoinSummary(auth.agent.user_id);

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "tweekart.com";
  const protocol = h.get("x-forwarded-proto") ?? "https";
  const baseUrl = `${protocol}://${host}`;

  return (
    <div className="space-y-6">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Agent&apos;s dashboard</h1>
          <p className="text-sm text-ink-600 mt-1">
            Welcome back, <b className="text-ink-900">{auth.agent.display_name}</b>. Commission rate: {auth.agent.commission_pct}%.
          </p>
        </div>
      </header>
      <BalanceCards summary={summary} />
      <ReferralCard code={auth.agent.referral_code} baseUrl={baseUrl} />
      <ActivityFeed />
    </div>
  );
}
