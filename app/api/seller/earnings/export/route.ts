import { requireSeller } from "@/features/seller/auth";
import { getEarnings } from "@/features/seller/server";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/seller/earnings/export?from=<iso>&to=<iso>  → earnings CSV
// Same date range as the Earnings report (from/to are ISO timestamps).
export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const sp = new URL(req.url).searchParams;
  const to = sp.get("to") ?? new Date().toISOString();
  const from = sp.get("from") ?? new Date(Date.now() - 30 * 86400 * 1000).toISOString();

  const { rows } = await getEarnings(auth.userId, from, to);

  const csv = toCsv(
    ["Date", "Order number", "Item", "Qty", "Gross (₹)", "Commission %", "Commission (₹)", "Net (₹)"],
    rows.map(r => [
      r.date.slice(0, 10),
      r.order_no,
      r.item_name,
      r.qty,
      r.gross,
      r.commission_pct,
      r.commission_amount,
      r.net
    ])
  );

  return csvResponse(csv, `tweekart-earnings-${to.slice(0, 10)}.csv`);
}
