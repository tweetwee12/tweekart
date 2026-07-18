import { requireSeller } from "@/features/seller/auth";
import { listSellerOrdersFiltered } from "@/features/seller/server";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";
import type { SellerOrderStatus } from "@/features/seller/types";

// GET /api/seller/orders/export?status=&from=&to=&q=  → orders CSV
// Honours the same filters as the Orders page so the download matches the view.
const ORDER_STATUS = new Set(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const sp = new URL(req.url).searchParams;
  const statusRaw = sp.get("status") ?? "";
  const status = (ORDER_STATUS.has(statusRaw) ? statusRaw : "all") as SellerOrderStatus | "all";
  const from = isDate(sp.get("from") ?? "") ? sp.get("from")! : undefined;
  const to = isDate(sp.get("to") ?? "") ? sp.get("to")! : undefined;
  const q = (sp.get("q") ?? "").trim() || undefined;

  const orders = await listSellerOrdersFiltered(auth.userId, { status, from, to, q });

  const csv = toCsv(
    ["Order number", "Placed on", "Status", "Items", "Item count", "Your revenue (₹)", "Ships to", "Return status"],
    orders.map(o => [
      o.order_no,
      o.placed_at.slice(0, 10),
      o.status,
      o.items.map(i => `${i.product_name} x${i.qty}`).join("; "),
      o.items.reduce((s, i) => s + i.qty, 0),
      o.total_for_seller,
      o.buyer_city,
      o.return_status === "none" ? "" : o.return_status
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-orders-${today}.csv`);
}
