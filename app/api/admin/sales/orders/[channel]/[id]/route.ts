import { getSaleDetail } from "@/features/admin/server/sales";
import { salesRoute, UUID_RE } from "@/features/admin/server/sales-route";

// GET /api/admin/sales/orders/:channel/:id — one sale's lines, parcels, refunds and financial breakdown.
export const GET = salesRoute<{ channel: string; id: string }>(({ params }) =>
  (params.channel === "b2c" || params.channel === "b2b") && UUID_RE.test(params.id)
    ? getSaleDetail(params.channel, params.id)
    : Promise.resolve(null)
);
