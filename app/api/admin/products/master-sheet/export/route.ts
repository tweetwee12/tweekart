import { requireAdmin } from "@/features/admin/auth";
import { getProductMasterSheet } from "@/features/admin/server/productMasterSheet";
import { denyResponse } from "@/lib/api-guard";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/products/master-sheet/export?q=…&from=YYYY-MM-DD&to=YYYY-MM-DD
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const params = new URL(req.url).searchParams;
  const q = params.get("q") ?? undefined;
  const from = params.get("from") ? `${params.get("from")}T00:00:00.000Z` : undefined;
  const to = params.get("to") ? `${params.get("to")}T23:59:59.999Z` : undefined;
  const rows = await getProductMasterSheet({ q, from, to });

  const csv = toCsv(
    [
      "Product code",
      "Seller code",
      "Product name",
      "Category",
      "Subcategory",
      "Description",
      "Brand",
      "Condition",
      "SKU",
      "HSN",
      "Opening stock",
      "Sales",
      "Added",
      "Closing stock",
      "Channel",
      "Base price",
      "Discount %",
      "B2B MOQ",
      "Images",
      "Video",
      "Specs",
      "Seller",
      "Status",
      "Visible",
      "Created"
    ],
    rows.map(r => [
      r.product_code,
      r.seller_code,
      r.name,
      r.main_category_name,
      r.category_name,
      r.description,
      r.brand_name,
      r.condition,
      r.sku,
      r.hsn_code,
      r.opening_stock,
      r.sales,
      r.added,
      r.closing_stock,
      r.channel,
      r.base_price,
      r.discount_pct,
      r.b2b_moq,
      r.image_count,
      r.video_count,
      r.specs_text,
      r.seller_business_name,
      r.approval_status,
      r.visible ? "yes" : "no",
      r.created_at.slice(0, 10)
    ])
  );

  const today = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `tweekart-product-master-sheet-${today}.csv`);
}
