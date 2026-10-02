import { listAgentSales } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/agents?… — every agent's referred sales and coins for the period.
export const GET = salesRoute(({ q }) => listAgentSales(q));
