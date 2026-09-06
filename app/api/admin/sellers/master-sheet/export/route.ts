import { requireAdmin } from "@/features/admin/auth";
import { getSellerMasterSheet } from "@/features/admin/server/sellerMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/sellers/master-sheet/export?q=… — CSV of the seller master sheet.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  const rows = await getSellerMasterSheet({ q });

  const csv = toCsv(
    [
      "Business name",
      "Email",
      "Phone",
      "GST number",
      "PAN number",
      "Address line 1",
      "City",
      "State",
      "Pincode",
      "Status",
      "Commission %",
      "Joined",
      "Products active",
      "Products pending",
      "Products rejected",
      "Inventory units",
      "Low stock listings",
      "Sales this month",
      "Net this month",
      "Payouts paid",
      "Payouts pending",
      "Last payout",
      "Returns filed",
      "Returns refunded"
    ],
    rows.map(r => [
      r.business_name,
      r.email,
      r.phone,
      r.gst_number,
      r.pan_number,
      r.address_line1,
      r.city,
      r.state,
      r.pincode,
      r.status,
      r.commission_pct,
      r.joined_at.slice(0, 10),
      r.products_active,
      r.products_pending,
      r.products_rejected,
      r.inventory_units,
      r.low_stock_count,
      r.monthly_sales,
      r.monthly_net,
      r.payouts_paid,
      r.payouts_pending,
      r.last_payout_at?.slice(0, 10) ?? "",
      r.returns_count,
      r.returns_refunded
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-seller-master-sheet-${today}.csv`);
}
