import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { sortTiers } from "./pricing";
import type { PriceTier } from "./types";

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

export type CatalogFilters = {
  category?: string;
  brand?: string[];
  condition?: Array<"new" | "refurbished">;
  q?: string;
};

const SELECT = `
  id, slug, name, condition, stock, images, b2b_moq,
  brand:brands(slug, name),
  category:categories(slug, name)
`;

export async function listB2BCatalog(filters: CatalogFilters): Promise<CatalogProduct[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("products")
    .select(SELECT)
    .eq("approval_status", "approved")
    .eq("visible", true)
    .eq("b2b_available", true)
    .gt("stock", 0);

  if (filters.q) q = q.ilike("name", `%${filters.q}%`);
  if (filters.category) q = q.eq("category.slug", filters.category);
  if (filters.brand?.length) q = q.in("brand.slug", filters.brand);
  if (filters.condition?.length) q = q.in("condition", filters.condition);
  q = q.order("name", { ascending: true }).limit(60);

  const { data, error } = await q;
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

  return products.map(p => ({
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
