import { getSalesOverview } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/overview?range=…&channel=… — KPIs for the period and the one before it.
export const GET = salesRoute(({ q }) => getSalesOverview(q));
