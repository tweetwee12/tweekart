import { requireAdmin } from "@/features/admin/auth";
import { getCustomerMasterSheet } from "@/features/admin/server/customerMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/customers/export?q=… — CSV of the unified customer master sheet.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  const rows = await getCustomerMasterSheet({ q });

  const csv = toCsv(
    [
      "Name",
      "Email",
      "Phone",
      "Role",
      "City",
      "State",
      "GST number",
      "Status",
      "Joined",
      "Wishlist count",
      "Wishlisted products",
      "Orders lifetime",
      "Spend lifetime",
      "Orders this month",
      "Spend this month",
      "Last order"
    ],
    rows.map(r => [
      r.name,
      r.email,
      r.phone,
      r.role,
      r.city,
      r.state,
      r.gst_number,
      r.status,
      r.created_at.slice(0, 10),
      r.wishlist_count,
      r.wishlist_products.join("; "),
      r.orders_count,
      r.total_spent,
      r.monthly_orders_count,
      r.monthly_spent,
      r.last_order_at?.slice(0, 10) ?? ""
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-customer-master-sheet-${today}.csv`);
}
