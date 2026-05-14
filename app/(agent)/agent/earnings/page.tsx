import { requireAgent } from "@/features/agent/auth";
import { getCoinSummary } from "@/features/agent/server";
import { BalanceCards } from "@/features/agent/components/BalanceCards";
import { LedgerTable } from "@/features/agent/components/LedgerTable";

export const dynamic = "force-dynamic";

export default async function AgentEarningsPage() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const summary = await getCoinSummary(auth.agent.user_id);

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Earnings</h1>
      <p className="text-sm text-ink-600">
        Coins are credited only after a referred buyer&apos;s order is verified and confirmed.
        Until then they show as <b className="text-warning-700">pending</b>.
      </p>
      <BalanceCards summary={summary} />
      <LedgerTable />
    </div>
  );
}
