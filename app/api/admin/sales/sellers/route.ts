import { listSellerSales } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/sellers?… — one page of per-seller sales.
export const GET = salesRoute(({ q }) => listSellerSales(q));
