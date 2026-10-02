import { getSalesTrend } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/trend?range=…&grain=day|week|month — gross, net, commission and B2C/B2B per bucket.
export const GET = salesRoute(({ q }) => getSalesTrend(q));
