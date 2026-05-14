import { requireAgent } from "@/features/agent/auth";
import { getCoinSummary } from "@/features/agent/server";
import { WithdrawalForm } from "@/features/agent/components/WithdrawalForm";

export const dynamic = "force-dynamic";

export default async function AgentWithdrawalsPage() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const summary = await getCoinSummary(auth.agent.user_id);

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Withdrawals</h1>
      <WithdrawalForm summary={summary} />
    </div>
  );
}
