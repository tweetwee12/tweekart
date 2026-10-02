import { getCategoryPerformance } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/categories?… — category → subcategory → brand → product tree.
export const GET = salesRoute(({ q }) => getCategoryPerformance(q));
