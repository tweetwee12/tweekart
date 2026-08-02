import { requireAdmin } from "@/features/admin/auth";
import { getProductMasterSheet } from "@/features/admin/server/productMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/products/master-sheet/export?q=… — CSV of the product master sheet.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  const rows = await getProductMasterSheet({ q });

  const csv = toCsv(
    [
      "Product name",
      "Condition",
      "Seller",
      "Seller code",
      "Category",
      "Category tag",
      "SKU",
      "HSN",
      "Price",
      "MRP",
      "Stock",
      "Status",
      "Visible",
      "Created"
    ],
    rows.map(r => [
      r.name,
      r.condition,
      r.seller_business_name,
      r.seller_code,
      r.category_name,
      r.category_tag,
      r.sku,
      r.hsn_code,
      r.price,
      r.mrp,
      r.stock,
      r.approval_status,
      r.visible ? "yes" : "no",
      r.created_at.slice(0, 10)
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-product-master-sheet-${today}.csv`);
}
