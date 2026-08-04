import { requireSeller } from "@/features/seller/auth";
import { getSellerSalesMasterSheet, resolveSalesDateRange, type SalesDateRangePreset } from "@/features/seller/salesMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

const VALID_PRESETS: SalesDateRangePreset[] = ["today", "week", "month", "year", "all", "custom"];

// GET /api/seller/sales/master-sheet/export?q=…&channel=…&range=…&from=…&to=…
// No customer email/phone in the export — name + shipping address only,
// same restriction as the on-screen table.
export async function GET(req: Request) {
  const auth = await requireSeller();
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

  const rows = await getSellerSalesMasterSheet(auth.userId, { from, to, channel, q });

  const csv = toCsv(
    [
      "Sold at",
      "Order no",
      "Channel",
      "Product name",
      "Condition",
      "Customer name",
      "Address line 1",
      "Address line 2",
      "City",
      "State",
      "Pincode",
      "Qty",
      "Unit price",
      "Billing price",
      "Platform charge",
      "Net to you"
    ],
    rows.map(r => [
      r.sold_at,
      r.order_no,
      r.channel.toUpperCase(),
      r.product_name,
      r.product_condition,
      r.customer_name,
      r.shipping_address?.line1 ?? null,
      r.shipping_address?.line2 ?? null,
      r.shipping_address?.city ?? null,
      r.shipping_address?.state ?? null,
      r.shipping_address?.pincode ?? null,
      r.qty,
      r.unit_price,
      r.billing_price,
      r.platform_charge,
      r.net_to_seller
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-seller-sales-master-sheet-${today}.csv`);
}
