import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { sortTiers } from "./pricing";
import { B2B_PROMO_SURFACE, B2B_PROMO_KIND, DEFAULT_B2B_PROMO_BANNERS } from "./promo";
import type { PriceTier } from "./types";
import type { B2BPromoBannerItem, HeroSlide } from "@/features/cms/types";

export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  category_slug: string;
  condition: "new" | "refurbished";
  stock: number;
  image: string | null;
  moq: number;
  tiers: PriceTier[];
};

// The B2B category strip mirrors the storefront home category strip verbatim
// (same categories + photos), just linked into the B2B catalog. Sourcing it from
// the CMS strip rather than deriving from product joins keeps it reliably
// populated and identical to the homepage.
export type B2BCategoryCard = { slug: string; name: string; image_url?: string };

export async function getB2BCategoryStripCards(): Promise<B2BCategoryCard[]> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("payload")
    .eq("surface", "home")
    .eq("kind", "category_strip")
    .eq("active", true)
    .limit(1)
    .maybeSingle();
  const cards = (data?.payload as { cards?: B2BCategoryCard[] } | undefined)?.cards ?? [];
  return cards
    .filter(c => c.slug && c.name)
    .map(c => ({ slug: c.slug, name: c.name, image_url: c.image_url }));
}

// Sliding hero for the B2B home. Prefers a B2B-specific hero (surface
// 'b2b_home', kind 'hero'); otherwise mirrors the storefront home hero so the
// B2B landing looks same-to-same as tweekart.com out of the box.
export async function getB2BHeroSlides(): Promise<HeroSlide[]> {
  const sb = await supabaseServer();
  for (const surface of [B2B_PROMO_SURFACE, "home"]) {
    const { data } = await sb
      .from("cms_sections")
      .select("payload")
      .eq("surface", surface)
      .eq("kind", "hero")
      .eq("active", true)
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();
    const slides = (data?.payload as { slides?: HeroSlide[] } | undefined)?.slides;
    if (slides && slides.length > 0) return slides;
  }
  return [];
}

// CMS-managed promo banners for the B2B home. Falls back to sensible defaults
// so the strip never blanks out before an admin configures it.
export async function getB2BPromoBanners(): Promise<B2BPromoBannerItem[]> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("payload")
    .eq("surface", B2B_PROMO_SURFACE)
    .eq("kind", B2B_PROMO_KIND)
    .eq("active", true)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();
  const banners = (data?.payload as { banners?: B2BPromoBannerItem[] } | undefined)?.banners;
  return banners && banners.length > 0 ? banners.slice(0, 2) : DEFAULT_B2B_PROMO_BANNERS;
}

export type CatalogFilters = {
  category?: string;
  brand?: string[];
  condition?: Array<"new" | "refurbished">;
  q?: string;
  page?: number;
  pageSize?: number;
};

export const B2B_PAGE_SIZE = 24;

export async function listB2BCatalog(
  filters: CatalogFilters
): Promise<{ items: CatalogProduct[]; total: number }> {
  const sb = await supabaseServer();
  const pageSize = filters.pageSize ?? B2B_PAGE_SIZE;
  const page = Math.max(1, filters.page ?? 1);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Use an inner join only on a relation we're filtering by, so the filter
  // actually narrows parent rows AND the exact count reflects it. Left as a
  // plain embed otherwise, so products with no category (a few exist) still show.
  const brandEmbed = filters.brand?.length ? "brand:brands!inner(slug, name)" : "brand:brands(slug, name)";
  const categoryEmbed = filters.category
    ? "category:categories!inner(slug, name)"
    : "category:categories(slug, name)";
  const select = `id, slug, name, condition, stock, images, b2b_moq, ${brandEmbed}, ${categoryEmbed}`;

  let q = sb
    .from("products")
    .select(select, { count: "exact" })
    .eq("approval_status", "approved")
    .eq("visible", true)
    .eq("b2b_available", true)
    .gt("stock", 0);

  // Multi-field keyword search (mirrors storefront listProducts): each token
  // must appear in the product name, description, processor, brand name, OR
  // category name. A single name-substring match dropped multi-word queries and
  // brand/category keywords — including the "Brand + Category" suggestions the
  // B2B typeahead generates (e.g. "HP Keyboard / Mouse"), which would otherwise
  // resolve to zero results.
  const qLower = filters.q?.toLowerCase().trim() ?? "";
  const tokens = qLower
    .split(/\s+/)
    // Strip characters that have meaning in PostgREST's `or` grammar / LIKE.
    .map(t => t.replace(/[(),%*"]/g, "").trim())
    .filter(Boolean)
    .slice(0, 6);
  if (tokens.length) {
    const [{ data: allBrands }, { data: allCats }] = await Promise.all([
      sb.from("brands").select("id, name"),
      sb.from("categories").select("id, name")
    ]);
    const brandList = (allBrands ?? []) as { id: string; name: string }[];
    const catList = (allCats ?? []) as { id: string; name: string }[];
    for (const tok of tokens) {
      const conds = [`name.ilike.%${tok}%`, `description.ilike.%${tok}%`, `processor.ilike.%${tok}%`];
      const bIds = brandList.filter(b => b.name.toLowerCase().includes(tok)).map(b => b.id);
      if (bIds.length) conds.push(`brand_id.in.(${bIds.join(",")})`);
      const cIds = catList.filter(c => c.name.toLowerCase().includes(tok)).map(c => c.id);
      if (cIds.length) conds.push(`category_id.in.(${cIds.join(",")})`);
      q = q.or(conds.join(","));
    }
  }
  if (filters.category) q = q.eq("category.slug", filters.category);
  if (filters.brand?.length) q = q.in("brand.slug", filters.brand);
  if (filters.condition?.length) q = q.in("condition", filters.condition);
  q = q.order("name", { ascending: true }).range(from, to);

  const { data, error, count } = await q;
  if (error) throw error;
  type Row = {
    id: string; slug: string; name: string; condition: "new" | "refurbished";
    stock: number; images: string[]; b2b_moq: number | null;
    brand: { slug: string; name: string } | null;
    category: { slug: string; name: string } | null;
  };
  const products = (data ?? []) as unknown as Row[];

  const ids = products.map(p => p.id);
  const { data: tiersData } = await sb
    .from("b2b_price_tiers")
    .select("id, product_id, label, min_qty, max_qty, unit_price")
    .in("product_id", ids)
    .eq("active", true);
  const tiersByProduct = new Map<string, PriceTier[]>();
  for (const row of ((tiersData ?? []) as (PriceTier & { product_id: string })[])) {
    const list = tiersByProduct.get(row.product_id) ?? [];
    list.push({ id: row.id, label: row.label, min_qty: row.min_qty, max_qty: row.max_qty, unit_price: row.unit_price });
    tiersByProduct.set(row.product_id, sortTiers(list));
  }

  const items = products.map(p => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    brand: p.brand?.name ?? "",
    category: p.category?.name ?? "",
    category_slug: p.category?.slug ?? "",
    condition: p.condition,
    stock: p.stock,
    image: p.images[0] ?? null,
    moq: p.b2b_moq ?? 1,
    tiers: tiersByProduct.get(p.id) ?? []
  }));
  return { items, total: count ?? items.length };
}

export type CatalogFacet = { slug: string; name: string };

// Distinct brands & categories that actually have an orderable B2B product, so
// the filter rail never offers a filter that returns nothing. Mirrors the base
// predicate used by listB2BCatalog.
export async function getB2BCatalogFacets(): Promise<{
  brands: CatalogFacet[];
  categories: CatalogFacet[];
}> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("brand:brands(slug, name), category:categories(slug, name)")
    .eq("approval_status", "approved")
    .eq("visible", true)
    .eq("b2b_available", true)
    .gt("stock", 0);
  if (error) throw error;

  type FacetRow = {
    brand: { slug: string; name: string } | null;
    category: { slug: string; name: string } | null;
  };
  const brands = new Map<string, string>();
  const categories = new Map<string, string>();
  for (const row of ((data ?? []) as unknown as FacetRow[])) {
    if (row.brand?.slug) brands.set(row.brand.slug, row.brand.name);
    if (row.category?.slug) categories.set(row.category.slug, row.category.name);
  }
  const toSorted = (m: Map<string, string>): CatalogFacet[] =>
    Array.from(m.entries())
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  return { brands: toSorted(brands), categories: toSorted(categories) };
}

export type B2BOrderListItem = {
  id: string;
  order_no: string;
  status: string;
  total: number;
  item_count: number;
  preview_name: string;
  submitted_at: string;
};

export async function listBuyerOrders(userId: string): Promise<B2BOrderListItem[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("b2b_orders")
    .select("id, order_no, status, total, submitted_at, items:b2b_order_items(name)")
    .eq("user_id", userId)
    .order("submitted_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  type Row = { id: string; order_no: string; status: string; total: number; submitted_at: string; items: Array<{ name: string }> };
  return ((data ?? []) as unknown as Row[]).map(r => ({
    id: r.id,
    order_no: r.order_no,
    status: r.status,
    total: r.total,
    item_count: r.items.length,
    preview_name: r.items[0]?.name ?? "—",
    submitted_at: r.submitted_at
  }));
}

export async function getDashboardSummary(userId: string) {
  const sb = await supabaseServer();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
  const quarterStart = new Date(now.getFullYear(), quarterMonth, 1).toISOString();

  const [monthRes, quarterRes, pendingRes, profileRes] = await Promise.all([
    sb.from("b2b_orders").select("total").eq("user_id", userId).gte("submitted_at", monthStart),
    sb.from("b2b_orders").select("total").eq("user_id", userId).gte("submitted_at", quarterStart),
    sb
      .from("b2b_orders")
      .select("id, order_no, total, submitted_at")
      .eq("user_id", userId)
      .eq("status", "verification_pending")
      .order("submitted_at", { ascending: false })
      .limit(5),
    sb.from("user_profiles").select("b2b_account_manager").eq("user_id", userId).maybeSingle()
  ]);

  const spend_month = (monthRes.data ?? []).reduce((s, r: { total: number }) => s + r.total, 0);
  const spend_quarter = (quarterRes.data ?? []).reduce((s, r: { total: number }) => s + r.total, 0);

  const defaultManager = {
    name: process.env.B2B_DEFAULT_ACCOUNT_MANAGER_NAME ?? "Tweekart Business",
    email: process.env.B2B_DEFAULT_ACCOUNT_MANAGER_EMAIL ?? "business@tweekart.in",
    phone: process.env.B2B_DEFAULT_ACCOUNT_MANAGER_PHONE ?? "+91 80000 00000"
  };
  const manager = (profileRes.data?.b2b_account_manager as typeof defaultManager | null) ?? defaultManager;

  return {
    spend_month,
    spend_quarter,
    pending_orders: (pendingRes.data ?? []) as Array<{ id: string; order_no: string; total: number; submitted_at: string }>,
    manager
  };
}

// ----------- Account ---------------------------------------------------

export type B2BAccountManager = { name: string; email: string; phone: string } | null;

export type B2BAccountSummary = {
  email: string | null;
  status: string;
  verified: boolean;
  joined_at: string | null;
  account_manager: B2BAccountManager;
  referral_code: string | null;
  orders_count: number;
  lifetime_value: number;
};

const DEFAULT_AM: NonNullable<B2BAccountManager> = {
  name: "Tweekart Business Team",
  email: "b2b@tweekart.com",
  phone: "+91 80 0000 0000"
};

export async function getBuyerAccount(userId: string): Promise<B2BAccountSummary> {
  const sb = await supabaseServer();

  // These four reads are mutually independent (each keyed by userId or the
  // session), so issue them concurrently instead of in series.
  const [{ data: profile }, { data: { user } }, { data: ref }, { data: orders }] = await Promise.all([
    sb
      .from("user_profiles")
      .select("status, b2b_verified, b2b_account_manager, created_at")
      .eq("user_id", userId)
      .maybeSingle(),
    sb.auth.getUser(),
    sb
      .from("agent_referrals")
      .select("referral_code")
      .eq("buyer_id", userId)
      .maybeSingle(),
    sb
      .from("b2b_orders")
      .select("total")
      .eq("user_id", userId)
  ]);

  const lifetime_value = (orders ?? []).reduce((s, o: { total: number }) => s + o.total, 0);

  const am = (profile?.b2b_account_manager ?? null) as B2BAccountManager;

  return {
    email: user?.email ?? null,
    status: profile?.status ?? "active",
    verified: !!profile?.b2b_verified,
    joined_at: profile?.created_at ?? null,
    account_manager: am ?? DEFAULT_AM,
    referral_code: ref?.referral_code ?? null,
    orders_count: (orders ?? []).length,
    lifetime_value
  };
}

// Used by the reorder flow — validates each item against current B2B catalog
// state (approved + visible + b2b_available + stock) and returns issues alongside the upserts.
export async function reorderIntoCart(
  userId: string,
  orderId: string
): Promise<{ added: number; skipped: Array<{ product_id: string; name: string; reason: "deleted" | "unpublished" | "not_b2b" | "out_of_stock" | "qty_capped" }> }> {
  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("b2b_orders")
    .select("id, user_id, items:b2b_order_items(product_id, qty, name)")
    .eq("id", orderId)
    .maybeSingle();
  if (!order || order.user_id !== userId) {
    throw new Error("order_not_found");
  }
  type Item = { product_id: string; qty: number; name: string };
  const items = (order.items ?? []) as Item[];

  const productIds = items.map(i => i.product_id);
  const { data: products } = await sb
    .from("products")
    .select("id, stock, approval_status, visible, b2b_available")
    .in("id", productIds);
  const byId = new Map<string, { stock: number; approval_status: string; visible: boolean; b2b_available: boolean }>(
    ((products ?? []) as Array<{ id: string; stock: number; approval_status: string; visible: boolean; b2b_available: boolean }>).map(p => [p.id, p])
  );

  // Resolve / create the buyer's B2B cart.
  const { data: existing } = await sb.from("b2b_carts").select("id").eq("user_id", userId).maybeSingle();
  let cartId = existing?.id;
  if (!cartId) {
    const { data: created } = await sb.from("b2b_carts").insert({ user_id: userId }).select("id").single();
    cartId = created?.id;
  }
  if (!cartId) throw new Error("cart_init_failed");

  const skipped: Array<{ product_id: string; name: string; reason: "deleted" | "unpublished" | "not_b2b" | "out_of_stock" | "qty_capped" }> = [];
  let added = 0;

  for (const item of items) {
    const p = byId.get(item.product_id);
    if (!p) {
      skipped.push({ product_id: item.product_id, name: item.name, reason: "deleted" });
      continue;
    }
    if (p.approval_status !== "approved" || !p.visible) {
      skipped.push({ product_id: item.product_id, name: item.name, reason: "unpublished" });
      continue;
    }
    if (!p.b2b_available) {
      skipped.push({ product_id: item.product_id, name: item.name, reason: "not_b2b" });
      continue;
    }
    if (p.stock <= 0) {
      skipped.push({ product_id: item.product_id, name: item.name, reason: "out_of_stock" });
      continue;
    }
    let qty = item.qty;
    if (qty > p.stock) {
      qty = p.stock;
      skipped.push({ product_id: item.product_id, name: item.name, reason: "qty_capped" });
    }

    const { data: line } = await sb
      .from("b2b_cart_items")
      .select("id")
      .eq("cart_id", cartId)
      .eq("product_id", item.product_id)
      .maybeSingle();
    if (line) await sb.from("b2b_cart_items").update({ qty }).eq("id", line.id);
    else await sb.from("b2b_cart_items").insert({ cart_id: cartId, product_id: item.product_id, qty });
    added++;
  }

  return { added, skipped };
}
