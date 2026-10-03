import { listSalesExecution } from "@/features/admin/server/sales-execution";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/execution?range=…&page= — one page of the Sales Execution Sheet, GST split.
export const GET = salesRoute(({ q }) => listSalesExecution(q));
