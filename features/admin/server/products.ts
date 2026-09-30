import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { resolveOrCreateBrand, resolveBrandIdBySlug, generateProductCode, saveProductVariants } from "../reference-data";
import { generateNextSellerCode } from "./sellers";
import { PACKAGE_MISSING_FILTER } from "@/lib/shipping-package";
import type { SizeChart } from "@/lib/size-chart";
import type { ReturnPolicy } from "@/lib/return-policy";

// ----------- Products ----------------------------------------------------

// Sellers and categories are hydrated separately rather than via PostgREST
// embedding because products.seller_id has no declared FK to sellers(user_id),
// so `seller:sellers(...)` returns PGRST200 "no relationship found in schema".
async function hydrateSellersAndCategories<T extends { seller_id: string | null; category_id: string | null }>(
  sb: Awaited<ReturnType<typeof supabaseServer>>,
  rows: T[]
): Promise<Array<T & { seller: { user_id: string; business_name: string } | null; category: { name: string } | null }>> {
  const sellerIds = Array.from(new Set(rows.map(r => r.seller_id).filter((x): x is string => !!x)));
  const categoryIds = Array.from(new Set(rows.map(r => r.category_id).filter((x): x is string => !!x)));
  const [sellersRes, categoriesRes] = await Promise.all([
    sellerIds.length
      ? sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds)
      : Promise.resolve({ data: [] as Array<{ user_id: string; business_name: string }> }),
    categoryIds.length
      ? sb.from("categories").select("id, name").in("id", categoryIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> })
  ]);
  const sellersMap = new Map((sellersRes.data ?? []).map(s => [s.user_id, s]));
  const categoriesMap = new Map((categoriesRes.data ?? []).map(c => [c.id, { name: c.name }]));
  return rows.map(r => ({
    ...r,
    seller: r.seller_id ? sellersMap.get(r.seller_id) ?? null : null,
    category: r.category_id ? categoriesMap.get(r.category_id) ?? null : null
  }));
}

export async function listAdminProducts(status: "pending" | "approved" | "rejected" | "all" | "hidden" | "no_package") {
  const sb = await supabaseServer();
  let q = sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, cod_available, b2b_available, b2b_moq, sku, hsn_code,
      is_catalog_template, rejection_reason, submitted_at, rejected_at,
      package_weight_kg, package_length_cm, package_width_cm, package_height_cm,
      seller_id, category_id, created_at
    `)
    .order("created_at", { ascending: false })
    .limit(1000);
  // "hidden" = approved but not visible to buyers (e.g. bulk-imported, awaiting a price).
  if (status === "hidden") q = q.eq("approval_status", "approved").eq("visible", false);
  // "no_package" = still sellable (not rejected) but with no box size/weight:
  // charged the flat delivery fee and impossible to book with Ekart.
  else if (status === "no_package") q = q.neq("approval_status", "rejected").or(PACKAGE_MISSING_FILTER);
  else if (status !== "all") q = q.eq("approval_status", status);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as Array<{
    seller_id: string | null;
    category_id: string | null;
    package_weight_kg: unknown;
    package_length_cm: unknown;
    package_width_cm: unknown;
    package_height_cm: unknown;
  }>;
  const withFlag = rows.map(r => ({
    ...r,
    package_missing: [r.package_weight_kg, r.package_length_cm, r.package_width_cm, r.package_height_cm].some(v => v == null)
  }));
  return hydrateSellersAndCategories(sb, withFlag);
}

/** True when a product has its box size and weight — required to approve it. */
export async function productHasPackage(id: string): Promise<boolean | null> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select("package_weight_kg, package_length_cm, package_width_cm, package_height_cm")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  return Object.values(data).every(v => v != null && Number(v) > 0);
}

export async function getAdminProduct(id: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, cod_available, b2b_available, b2b_moq, sku, hsn_code,
      rejection_reason, submitted_at, rejected_at,
      seller_id, category_id
    `)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const [hydrated] = await hydrateSellersAndCategories(sb, [data as { seller_id: string | null; category_id: string | null }]);
  return hydrated;
}

// Promote/demote a product as a reusable catalog template. Only APPROVED
// products may be promoted (a template's data is shown to sellers as a starting
// point, so it must be vetted). Returns the new flag or a denial reason.
export async function setCatalogTemplate(
  productId: string,
  on: boolean
): Promise<{ ok: true; is_catalog_template: boolean } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("approval_status")
    .eq("id", productId)
    .maybeSingle();
  if (!product) return { ok: false, reason: "not_found" };
  if (on && product.approval_status !== "approved") {
    return { ok: false, reason: "not_approved" };
  }
  const { error } = await sb
    .from("products")
    .update({
      is_catalog_template: on,
      catalog_promoted_at: on ? new Date().toISOString() : null
    })
    .eq("id", productId);
  if (error) return { ok: false, reason: error.message };
  return { ok: true, is_catalog_template: on };
}

// Full admin edit: rewrites the editable product fields and (optionally) the
// admin-only override flags (cod_available, visible). Approval status is NOT
// changed here — use the approve/reject routes for that. Stock is updated as
// the new absolute value (no atomic delta).
export async function updateAdminProduct(
  id: string,
  draft: {
    name: string;
    description: string;
    category_slug: string;
    brand_slug?: string | null;
    brand_name?: string | null;
    condition: "new" | "refurbished";
    channel: "b2c" | "b2b";
    base_price: number;
    discount_price?: number | null;
    stock: number;
    images: string[];
    videos: string[];
    specs: Record<string, string>;
    b2b_moq?: number | null;
    sku?: string | null;
    hsn_code?: string | null;
    // Shipping package (migration 056) — see lib/shipping-package.ts.
    package_size?: string | null;
    package_length_cm?: number | null;
    package_width_cm?: number | null;
    package_height_cm?: number | null;
    package_weight_kg?: number | null;
    // Warranty in months (migration 058) — see lib/warranty.ts.
    warranty_months?: number | null;
    // Size chart and return terms (migration 093).
    size_chart?: SizeChart | null;
    return_policy?: ReturnPolicy;
    return_window_days?: number;
    variants?: Array<{ attributes: Record<string, string>; sku?: string | null; price?: number | null; mrp?: number | null; stock: number; images: string[] }> | null;
  },
  flags: { cod_available?: boolean; visible?: boolean } = {},
  // Brand creation is admin-only. The admin edit route passes true; the agent
  // delegate leaves it false so agents can only reference existing brands.
  opts: { allowBrandCreate?: boolean } = {}
): Promise<void> {
  const sb = await supabaseServer();
  const [{ data: cat }, brand_id] = await Promise.all([
    sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle(),
    opts.allowBrandCreate
      ? resolveOrCreateBrand(draft.brand_slug, draft.brand_name)
      : resolveBrandIdBySlug(draft.brand_slug)
  ]);

  const price = draft.discount_price ?? draft.base_price;
  const isB2B = draft.channel === "b2b";
  const update: Record<string, unknown> = {
    name: draft.name,
    description: draft.description,
    category_id: cat?.id ?? null,
    brand_id,
    condition: draft.condition,
    price,
    mrp: draft.base_price,
    stock: draft.stock,
    images: draft.images,
    videos: draft.videos,
    specs: draft.specs,
    sku: draft.sku ?? null,
    hsn_code: draft.hsn_code ?? null,
    package_size: draft.package_size ?? null,
    package_length_cm: draft.package_length_cm ?? null,
    package_width_cm: draft.package_width_cm ?? null,
    package_height_cm: draft.package_height_cm ?? null,
    package_weight_kg: draft.package_weight_kg ?? null,
    // Warranty (migration 058). Null for every category that is not asked
    // for one — the form sends null rather than omitting the field, so a
    // listing moved out of electronics stops claiming a warranty.
    warranty_months: draft.warranty_months ?? null,
    // Only when the form sent them, so an older client cannot wipe a chart.
    ...(draft.size_chart !== undefined ? { size_chart: draft.size_chart } : {}),
    ...(draft.return_policy !== undefined ? { return_policy: draft.return_policy } : {}),
    ...(draft.return_window_days !== undefined ? { return_window_days: draft.return_window_days } : {}),
    b2b_moq: isB2B ? draft.b2b_moq ?? null : null,
    b2b_available: isB2B,
    b2c_available: !isB2B
  };
  if (typeof flags.cod_available === "boolean") update.cod_available = flags.cod_available;
  if (typeof flags.visible === "boolean") update.visible = flags.visible;

  const { error } = await sb.from("products").update(update).eq("id", id);
  if (error) throw error;
  await saveProductVariants(id, draft.variants);
}

// Soft delete: hides the product from storefront while preserving the row so
// past order_items / payouts keep their foreign-key target. Use a hard delete
// only when no order has ever referenced the product.
export async function softDeleteAdminProduct(id: string): Promise<void> {
  const sb = await supabaseServer();
  const { error } = await sb.from("products").update({ visible: false }).eq("id", id);
  if (error) throw error;
}

// ----------- Admin-owned product creation -------------------------------

const PLATFORM_SELLER_BUSINESS_NAME = "Tweekart Platform";

// Returns the user_id of the shared platform "seller" row used as the owner
// for admin-created products. Bootstraps the row on first call using the
// calling admin's user_id. Subsequent calls reuse the same row.
async function getOrCreatePlatformSellerId(adminUserId: string): Promise<string> {
  const sb = await supabaseServer();
  const { data: existing } = await sb
    .from("sellers")
    .select("user_id")
    .eq("business_name", PLATFORM_SELLER_BUSINESS_NAME)
    .maybeSingle();
  if (existing?.user_id) return existing.user_id as string;

  const { error } = await sb.from("sellers").insert({
    user_id: adminUserId,
    business_name: PLATFORM_SELLER_BUSINESS_NAME,
    commission_pct: 0,
    seller_code: await generateNextSellerCode()
  });
  if (error) throw new Error(`platform_seller_bootstrap_failed: ${error.message}`);
  return adminUserId;
}

function slugifyForAdmin(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

export async function createAdminProduct(
  adminUserId: string,
  draft: {
    name: string;
    description: string;
    category_slug: string;
    brand_slug?: string | null;
    brand_name?: string | null;
    condition: "new" | "refurbished";
    channel: "b2c" | "b2b";
    base_price: number;
    discount_price?: number | null;
    stock: number;
    images: string[];
    videos: string[];
    specs: Record<string, string>;
    b2b_moq?: number | null;
    sku?: string | null;
    hsn_code?: string | null;
    // Shipping package (migration 056) — see lib/shipping-package.ts.
    package_size?: string | null;
    package_length_cm?: number | null;
    package_width_cm?: number | null;
    package_height_cm?: number | null;
    package_weight_kg?: number | null;
    // Warranty in months (migration 058) — see lib/warranty.ts.
    warranty_months?: number | null;
    // Size chart and return terms (migration 093).
    size_chart?: SizeChart | null;
    return_policy?: ReturnPolicy;
    return_window_days?: number;
    variants?: Array<{ attributes: Record<string, string>; sku?: string | null; price?: number | null; mrp?: number | null; stock: number; images: string[] }> | null;
  }
): Promise<{ id: string }> {
  const sb = await supabaseServer();
  const sellerId = await getOrCreatePlatformSellerId(adminUserId);

  const [{ data: cat }, brand_id] = await Promise.all([
    sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle(),
    resolveOrCreateBrand(draft.brand_slug, draft.brand_name)
  ]);

  const price = draft.discount_price ?? draft.base_price;
  const slug = `${slugifyForAdmin(draft.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const isB2B = draft.channel === "b2b";
  const product_code = await generateProductCode(sellerId, cat?.id ?? null);

  const { data, error } = await sb
    .from("products")
    .insert({
      seller_id: sellerId,
      slug,
      name: draft.name,
      description: draft.description,
      category_id: cat?.id ?? null,
      brand_id,
      product_code,
      condition: draft.condition,
      price,
      mrp: draft.base_price,
      stock: draft.stock,
      images: draft.images,
      videos: draft.videos,
      specs: draft.specs,
      sku: draft.sku ?? null,
      hsn_code: draft.hsn_code ?? null,
      package_size: draft.package_size ?? null,
      package_length_cm: draft.package_length_cm ?? null,
      package_width_cm: draft.package_width_cm ?? null,
      package_height_cm: draft.package_height_cm ?? null,
      package_weight_kg: draft.package_weight_kg ?? null,
      // Warranty (migration 058). Null for every category that is not asked
      // for one — the form sends null rather than omitting the field, so a
      // listing moved out of electronics stops claiming a warranty.
      warranty_months: draft.warranty_months ?? null,
    // Only when the form sent them, so an older client cannot wipe a chart.
    ...(draft.size_chart !== undefined ? { size_chart: draft.size_chart } : {}),
    ...(draft.return_policy !== undefined ? { return_policy: draft.return_policy } : {}),
    ...(draft.return_window_days !== undefined ? { return_window_days: draft.return_window_days } : {}),
      b2b_moq: isB2B ? draft.b2b_moq ?? null : null,
      b2b_available: isB2B,
      b2c_available: !isB2B,
      approval_status: "approved",
      visible: true,
      submitted_at: now
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("insert_failed");

  await saveProductVariants(data.id, draft.variants);
  return { id: data.id };
}
