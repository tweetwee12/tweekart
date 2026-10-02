import { getAgentSalesDetail } from "@/features/admin/server/sales";
import { salesRoute, UUID_RE } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/agents/:id?range=… — referred customers, attributed orders and the coin ledger.
export const GET = salesRoute<{ id: string }>(({ q, params }) =>
  UUID_RE.test(params.id) ? getAgentSalesDetail(params.id, q) : Promise.resolve(null)
);
