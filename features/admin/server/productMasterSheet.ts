import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export type ProductMasterRow = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  sku: string | null;
  hsn_code: string | null;
  price: number;
  mrp: number;
  stock: number;
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
  created_at: string;
  category_name: string | null;
  category_tag: string | null;
  seller_business_name: string | null;
  seller_code: string | null;
};

// Every product across every seller, with the identity columns from the
// "Product Master Sheet" reference (seller code, category tag) alongside
// the SKU/HSN each seller already enters. Read-only, like the Seller/
// Customer master sheets — editing happens on the existing Products/
// Sellers pages, not here.
//
// seller/category are hydrated separately: products.seller_id has no
// declared FK to sellers(user_id) (see features/admin/server/products.ts),
// so PostgREST embedding would 400. category_id DOES have a declared FK,
// but it's fetched the same way here for one consistent code path.
export async function getProductMasterSheet(opts: { q?: string } = {}): Promise<ProductMasterRow[]> {
  const sb = await supabaseServer();
  let query = sb
    .from("products")
    .select("id, slug, name, condition, sku, hsn_code, price, mrp, stock, approval_status, visible, created_at, seller_id, category_id")
    .order("created_at", { ascending: false })
    .limit(2000);
  const term = opts.q?.trim();
  if (term) query = query.ilike("name", `%${term}%`);
  const { data, error } = await query;
  if (error) throw error;

  type Row = {
    id: string;
    slug: string;
    name: string;
    condition: "new" | "refurbished";
    sku: string | null;
    hsn_code: string | null;
    price: number;
    mrp: number;
    stock: number;
    approval_status: "pending" | "approved" | "rejected";
    visible: boolean;
    created_at: string;
    seller_id: string | null;
    category_id: string | null;
  };
  const rows = (data ?? []) as Row[];

  const sellerIds = Array.from(new Set(rows.map(r => r.seller_id).filter((x): x is string => !!x)));
  const categoryIds = Array.from(new Set(rows.map(r => r.category_id).filter((x): x is string => !!x)));
  const [sellersRes, categoriesRes] = await Promise.all([
    sellerIds.length > 0
      ? sb.from("sellers").select("user_id, business_name, seller_code").in("user_id", sellerIds)
      : Promise.resolve({ data: [] as Array<{ user_id: string; business_name: string; seller_code: string | null }> }),
    categoryIds.length > 0
      ? sb.from("categories").select("id, name, category_tag").in("id", categoryIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; category_tag: string | null }> })
  ]);
  const sellerById = new Map((sellersRes.data ?? []).map(s => [s.user_id, s]));
  const categoryById = new Map((categoriesRes.data ?? []).map(c => [c.id, c]));

  return rows.map(r => {
    const seller = r.seller_id ? sellerById.get(r.seller_id) ?? null : null;
    const category = r.category_id ? categoryById.get(r.category_id) ?? null : null;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      condition: r.condition,
      sku: r.sku,
      hsn_code: r.hsn_code,
      price: r.price,
      mrp: r.mrp,
      stock: r.stock,
      approval_status: r.approval_status,
      visible: r.visible,
      created_at: r.created_at,
      category_name: category?.name ?? null,
      category_tag: category?.category_tag ?? null,
      seller_business_name: seller?.business_name ?? null,
      seller_code: seller?.seller_code ?? null
    };
  });
}
