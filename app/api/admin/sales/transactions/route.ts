import { listSalesTransactions } from "@/features/admin/server/sales";
import { salesRoute } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/transactions?…&sort=&dir=&page= — one page of orders, filtered and sorted in Postgres.
export const GET = salesRoute(({ q }) => listSalesTransactions(q));
