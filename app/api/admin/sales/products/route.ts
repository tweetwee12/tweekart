import { listProductPerformance } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/products?…&sort=units|gross|net|asp|refunded_units — one page of product performance.
export const GET = salesRoute(({ q }) => listProductPerformance(q));
