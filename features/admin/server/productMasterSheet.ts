import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getCategoryTaxonomy } from "@/features/categories/server";

export type ProductMasterRow = {
  id: string;
  slug: string;
  product_code: string | null;
  name: string;
  description: string | null;
  condition: "new" | "refurbished";
  sku: string | null;
  hsn_code: string | null;
  brand_name: string | null;
  main_category_name: string | null; // taxonomy parent, e.g. "Electronics" — the sheet's "Category"
  category_name: string | null;      // real categories row, e.g. "Graphics Card" — the sheet's "Subcategory"
  category_tag: string | null;
  seller_business_name: string | null;
  seller_code: string | null;
  channel: "b2b" | "b2c" | "both" | "neither";
  base_price: number;
  discount_pct: number; // 0-100, derived from (mrp - price) / mrp
  b2b_moq: number | null;
  opening_stock: number;
  sales: number;
  added: number;
  closing_stock: number;
  image_count: number;
  video_count: number;
  specs_text: string; // "Key: Value, Key: Value" — flattened for a spreadsheet-style cell
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
  created_at: string;
};

type StockMovementRow = {
  product_id: string;
  opening_stock: number;
  sales: number;
  added: number;
  closing_stock: number;
};

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

// Every product across every seller, with the identity + pricing + stock-
// movement columns from the "Product Master Sheet" reference. Read-only,
// like the Seller/Customer master sheets — editing happens on the existing
// Products/Sellers pages, not here.
//
// seller is hydrated separately: products.seller_id has no declared FK to
// sellers(user_id) (see features/admin/server/products.ts), so PostgREST
// embedding would 400. category_id/brand_id DO have declared FKs but are
// fetched the same manual way for one consistent code path.
//
// Opening/Sales/Add/Closing come from product_stock_movement() (migration
// 038), defaulting to the current calendar month when no range is given.
export async function getProductMasterSheet(
  opts: { q?: string; from?: string; to?: string; sellerId?: string } = {}
): Promise<ProductMasterRow[]> {
  const sb = await supabaseServer();
  const now = new Date();
  const fromIso = opts.from ?? startOfMonth(now).toISOString();
  const toIso = opts.to ?? now.toISOString();

  let query = sb
    .from("products")
    .select(
      "id, slug, product_code, name, description, condition, sku, hsn_code, price, mrp, stock, images, videos, specs, b2c_available, b2b_available, b2b_moq, approval_status, visible, created_at, seller_id, category_id, brand_id"
    )
    .order("created_at", { ascending: false })
    .limit(2000);
  if (opts.sellerId) query = query.eq("seller_id", opts.sellerId);
  const term = opts.q?.trim();
  if (term) query = query.ilike("name", `%${term}%`);
  const { data, error } = await query;
  if (error) throw error;

  type Row = {
    id: string;
    slug: string;
    product_code: string | null;
    name: string;
    description: string | null;
    condition: "new" | "refurbished";
    sku: string | null;
    hsn_code: string | null;
    price: number;
    mrp: number;
    stock: number;
    images: string[];
    videos: string[];
    specs: Record<string, string> | null;
    b2c_available: boolean;
    b2b_available: boolean;
    b2b_moq: number | null;
    approval_status: "pending" | "approved" | "rejected";
    visible: boolean;
    created_at: string;
    seller_id: string | null;
    category_id: string | null;
    brand_id: string | null;
  };
  const rows = (data ?? []) as Row[];

  const sellerIds = Array.from(new Set(rows.map(r => r.seller_id).filter((x): x is string => !!x)));
  const categoryIds = Array.from(new Set(rows.map(r => r.category_id).filter((x): x is string => !!x)));
  const brandIds = Array.from(new Set(rows.map(r => r.brand_id).filter((x): x is string => !!x)));
  const productIds = rows.map(r => r.id);

  const [sellersRes, categoriesRes, brandsRes, taxonomy, movementRes] = await Promise.all([
    sellerIds.length > 0
      ? sb.from("sellers").select("user_id, business_name, seller_code").in("user_id", sellerIds)
      : Promise.resolve({ data: [] as Array<{ user_id: string; business_name: string; seller_code: string | null }> }),
    categoryIds.length > 0
      ? sb.from("categories").select("id, name, slug, category_tag").in("id", categoryIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; slug: string; category_tag: string | null }> }),
    brandIds.length > 0
      ? sb.from("brands").select("id, name").in("id", brandIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    getCategoryTaxonomy(),
    productIds.length > 0
      ? sb.rpc("product_stock_movement", { p_from: fromIso, p_to: toIso })
      : Promise.resolve({ data: [] as StockMovementRow[] })
  ]);

  const sellerById = new Map((sellersRes.data ?? []).map(s => [s.user_id, s]));
  const categoryById = new Map((categoriesRes.data ?? []).map(c => [c.id, c]));
  const brandById = new Map((brandsRes.data ?? []).map(b => [b.id, b.name]));
  const movement = (movementRes.data ?? []) as unknown as StockMovementRow[];
  const movementByProduct = new Map(movement.map(m => [m.product_id, m]));

  // Real category slug -> main taxonomy category name (mirrors CatalogProductForm's parentOf).
  const mainNameBySubSlug = new Map<string, string>();
  for (const main of taxonomy) for (const sub of main.subs) mainNameBySubSlug.set(sub.slug, main.name);

  return rows.map(r => {
    const seller = r.seller_id ? sellerById.get(r.seller_id) ?? null : null;
    const category = r.category_id ? categoryById.get(r.category_id) ?? null : null;
    const movement = movementByProduct.get(r.id) ?? null;

    const channel: ProductMasterRow["channel"] =
      r.b2b_available && r.b2c_available ? "both" : r.b2b_available ? "b2b" : r.b2c_available ? "b2c" : "neither";
    const discount_pct = r.mrp > 0 ? Math.round(((r.mrp - r.price) / r.mrp) * 100) : 0;

    const specs = r.specs ?? {};
    const specs_text = Object.entries(specs)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ");

    return {
      id: r.id,
      slug: r.slug,
      product_code: r.product_code,
      name: r.name,
      description: r.description,
      condition: r.condition,
      sku: r.sku,
      hsn_code: r.hsn_code,
      brand_name: r.brand_id ? brandById.get(r.brand_id) ?? null : null,
      main_category_name: category ? mainNameBySubSlug.get(category.slug) ?? null : null,
      category_name: category?.name ?? null,
      category_tag: category?.category_tag ?? null,
      seller_business_name: seller?.business_name ?? null,
      seller_code: seller?.seller_code ?? null,
      channel,
      base_price: r.mrp,
      discount_pct,
      b2b_moq: r.b2b_available ? r.b2b_moq : null,
      opening_stock: movement?.opening_stock ?? r.stock,
      sales: movement?.sales ?? 0,
      added: movement?.added ?? 0,
      closing_stock: movement?.closing_stock ?? r.stock,
      image_count: r.images?.length ?? 0,
      video_count: r.videos?.length ?? 0,
      specs_text,
      approval_status: r.approval_status,
      visible: r.visible,
      created_at: r.created_at
    };
  });
}
