import { requireAdmin } from "@/features/admin/auth";
import { getSalesMasterSheet, resolveSalesDateRange, type SalesDateRangePreset } from "@/features/admin/server/salesMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

const VALID_PRESETS: SalesDateRangePreset[] = ["today", "week", "month", "year", "all", "custom"];

// GET /api/admin/sales/master-sheet/export?q=…&channel=…&range=…&from=…&to=… — CSV of the sales master sheet.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const sp = new URL(req.url).searchParams;
  const q = sp.get("q") ?? undefined;
  const channelParam = sp.get("channel");
  const channel = channelParam === "b2c" || channelParam === "b2b" ? channelParam : "all";
  const fromParam = sp.get("from") ?? undefined;
  const toParam = sp.get("to") ?? undefined;
  const isCustom = !!(fromParam || toParam);
  const rangeParam = sp.get("range");
  const preset: SalesDateRangePreset = isCustom
    ? "custom"
    : rangeParam && VALID_PRESETS.includes(rangeParam as SalesDateRangePreset)
      ? (rangeParam as SalesDateRangePreset)
      : "today";
  const { from, to } = resolveSalesDateRange(preset, fromParam, toParam);

  const rows = await getSalesMasterSheet({ from, to, channel, q });

  const csv = toCsv(
    [
      "Sold at",
      "Order no",
      "Channel",
      "Product ID",
      "Product name",
      "Condition",
      "Category",
      "Seller",
      "Customer name",
      "Customer email",
      "Qty",
      "Product price",
      "Billing price",
      "Platform charge"
    ],
    rows.map(r => [
      r.sold_at,
      r.order_no,
      r.channel.toUpperCase(),
      r.product_id,
      r.product_name,
      r.product_condition,
      r.category_name,
      r.seller_business_name,
      r.customer_name,
      r.customer_email,
      r.qty,
      r.product_price,
      r.billing_price,
      r.platform_charge
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-sales-master-sheet-${today}.csv`);
}
