import { getSellerSalesDetail } from "@/features/admin/server/sales";
import { salesRoute, UUID_RE } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/sellers/:id?range=… — one seller's trend, products, categories, refunds and payouts.
export const GET = salesRoute<{ id: string }>(({ q, params }) =>
  UUID_RE.test(params.id) ? getSellerSalesDetail(params.id, q) : Promise.resolve(null)
);
