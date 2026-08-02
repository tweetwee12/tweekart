import {
  listAgentWithdrawals,
  listPayouts,
  listPendingB2BPayments,
  listGstRateReference
} from "@/features/admin/server";
import { B2BPaymentsReviewer } from "@/features/admin/components/B2BPaymentsReviewer";
import { PayoutsAdminTable } from "@/features/admin/components/PayoutsAdminTable";
import { AgentWithdrawalsAdminTable } from "@/features/admin/components/AgentWithdrawalsAdminTable";
import { GstRateReferenceManager } from "@/features/admin/components/GstRateReferenceManager";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage() {
  const [receipts, payouts, withdrawals, gstRates] = await Promise.all([
    listPendingB2BPayments(),
    listPayouts("payable"),
    listAgentWithdrawals("pending"),
    listGstRateReference()
  ]);

  return (
    <div className="space-y-7">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Finance</h1>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">B2B payment receipts</h2>
        <B2BPaymentsReviewer receipts={receipts as Parameters<typeof B2BPaymentsReviewer>[0]["receipts"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Seller payouts (payable)</h2>
        <PayoutsAdminTable rows={payouts as Parameters<typeof PayoutsAdminTable>[0]["rows"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Agent withdrawals (pending)</h2>
        <AgentWithdrawalsAdminTable rows={withdrawals as Parameters<typeof AgentWithdrawalsAdminTable>[0]["rows"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">GST rate reference (HSN picker)</h2>
        <GstRateReferenceManager rows={gstRates} />
      </section>
    </div>
  );
}
