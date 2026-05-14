import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getSellerProfile } from "./auth";
import type {
  DashboardSummary,
  EarningsRow,
  Payout,
  ProductDraft,
  SellerOrderItem,
  SellerProduct
} from "./types";

// ----------- Dashboard ---------------------------------------------------

export async function getDashboardSummary(sellerId: string): Promise<DashboardSummary> {
  const sb = await supabaseServer();
  const since30 = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);

  const [revenueRes, ordersTodayRes, payoutsRes, lowStockRes, rejectionsRes] = await Promise.all([
    sb
      .from("order_items")
      .select("net_to_seller, orders!inner(placed_at)")
      .eq("seller_id", sellerId)
      .gte("orders.placed_at", since30),
    sb
      .from("order_items")
      .select("id, orders!inner(placed_at, status)")
      .eq("seller_id", sellerId)
      .gte("orders.placed_at", startToday.toISOString()),
    sb
      .from("payouts")
      .select("net")
      .eq("seller_id", sellerId)
      .in("status", ["pending", "payable"]),
    sb
      .from("products")
      .select("id, name, slug, stock")
      .eq("seller_id", sellerId)
      .eq("approval_status", "approved")
      .lt("stock", 5)
      .order("stock", { ascending: true })
      .limit(10),
    sb
      .from("products")
      .select("id, name, slug, rejection_reason, rejected_at")
      .eq("seller_id", sellerId)
      .eq("approval_status", "rejected")
      .order("rejected_at", { ascending: false })
      .limit(5)
  ]);

  const revenue_30d = (revenueRes.data ?? []).reduce(
    (s, r: { net_to_seller: number | null }) => s + (r.net_to_seller ?? 0),
    0
  );
  const orders_today = (ordersTodayRes.data ?? []).length;
  const pending_payouts = (payoutsRes.data ?? []).reduce((s, r: { net: number }) => s + r.net, 0);

  return {
    revenue_30d,
    orders_today,
    pending_payouts,
    low_stock: (lowStockRes.data ?? []) as DashboardSummary["low_stock"],
    recent_rejections: ((rejectionsRes.data ?? []) as Array<{
      id: string;
      name: string;
      slug: string;
      rejection_reason: string | null;
      rejected_at: string | null;
    }>)
      .filter(r => !!r.rejection_reason && !!r.rejected_at)
      .map(r => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        rejection_reason: r.rejection_reason!,
        rejected_at: r.rejected_at!
      }))
  };
}

// ----------- Products ----------------------------------------------------

export async function listSellerProducts(sellerId: string): Promise<SellerProduct[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      category:categories(name)
    `)
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as Array<SellerProduct & { category: { name: string } | null }>).map(p => ({
    ...p,
    category: p.category?.name ?? ""
  }));
}

export async function getSellerProduct(sellerId: string, id: string): Promise<SellerProduct | null> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      category:categories(name)
    `)
    .eq("seller_id", sellerId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as SellerProduct & { category: { name: string } | null };
  return { ...row, category: row.category?.name ?? "" };
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

export async function createSellerProduct(sellerId: string, draft: ProductDraft): Promise<{ id: string }> {
  const sb = await supabaseServer();
  const { data: cat } = await sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle();
  const price = draft.discount_price ?? draft.base_price;
  const slug = `${slugify(draft.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const { data, error } = await sb
    .from("products")
    .insert({
      seller_id: sellerId,
      slug,
      name: draft.name,
      description: draft.description,
      category_id: cat?.id ?? null,
      condition: draft.condition,
      price,
      mrp: draft.base_price,
      stock: draft.stock,
      images: draft.images,
      specs: draft.specs,
      b2b_moq: draft.b2b_moq ?? null,
      b2b_available: draft.b2b_moq != null,
      approval_status: "pending",
      visible: false,
      submitted_at: new Date().toISOString()
    })
    .select("id")
    .single();
  if (error || !data) throw error;
  return { id: data.id };
}

export async function resubmitSellerProduct(sellerId: string, id: string, draft: ProductDraft): Promise<void> {
  const sb = await supabaseServer();
  const { data: cat } = await sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle();
  const price = draft.discount_price ?? draft.base_price;
  await sb
    .from("products")
    .update({
      name: draft.name,
      description: draft.description,
      category_id: cat?.id ?? null,
      condition: draft.condition,
      price,
      mrp: draft.base_price,
      stock: draft.stock,
      images: draft.images,
      specs: draft.specs,
      b2b_moq: draft.b2b_moq ?? null,
      b2b_available: draft.b2b_moq != null,
      approval_status: "pending",
      visible: false,
      rejection_reason: null,
      rejected_at: null,
      submitted_at: new Date().toISOString()
    })
    .eq("id", id)
    .eq("seller_id", sellerId);
}

// ----------- Orders ------------------------------------------------------

export async function listSellerOrders(sellerId: string): Promise<SellerOrderItem[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("order_items")
    .select(`
      id, qty, unit_price, line_total, name,
      order:orders!inner(id, order_no, status, placed_at, address_snapshot)
    `)
    .eq("seller_id", sellerId)
    .order("orders.placed_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  type Row = {
    id: string;
    qty: number;
    unit_price: number;
    line_total: number;
    name: string;
    order: {
      id: string;
      order_no: string;
      status: SellerOrderItem["status"];
      placed_at: string;
      address_snapshot: { city: string };
    };
  };
  return ((data ?? []) as unknown as Row[]).map(r => ({
    id: r.id,
    order_id: r.order.id,
    order_no: r.order.order_no,
    product_name: r.name,
    qty: r.qty,
    unit_price: r.unit_price,
    line_total: r.line_total,
    status: r.order.status,
    buyer_city: r.order.address_snapshot?.city ?? "—",
    placed_at: r.order.placed_at
  }));
}

const ALLOWED_TRANSITIONS: Record<SellerOrderItem["status"], SellerOrderItem["status"][]> = {
  placed: ["confirmed"],
  confirmed: ["packed"],
  packed: ["shipped"],
  shipped: [],            // delivered is set by logistics, not seller
  delivered: [],
  cancelled: []
};

export async function transitionOrderStatus(
  sellerId: string,
  orderId: string,
  next: SellerOrderItem["status"]
): Promise<{ ok: boolean; reason?: string }> {
  const sb = await supabaseServer();
  // Verify the order has at least one item belonging to this seller.
  const { data: belongs } = await sb
    .from("order_items")
    .select("id")
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .limit(1);
  if (!belongs || belongs.length === 0) return { ok: false, reason: "not_your_order" };

  const { data: order } = await sb.from("orders").select("status").eq("id", orderId).maybeSingle();
  if (!order) return { ok: false, reason: "not_found" };
  const allowed = ALLOWED_TRANSITIONS[order.status as SellerOrderItem["status"]] ?? [];
  if (!allowed.includes(next)) return { ok: false, reason: "transition_blocked" };

  await sb.from("orders").update({ status: next }).eq("id", orderId);
  return { ok: true };
}

// ----------- Earnings + payouts ------------------------------------------

export async function getEarnings(
  sellerId: string,
  fromIso: string,
  toIso: string
): Promise<{ rows: EarningsRow[]; total_gross: number; total_commission: number; total_net: number; commission_pct: number }> {
  const sb = await supabaseServer();
  const profile = await getSellerProfile(sellerId);
  const commission_pct = profile?.commission_pct ?? 12;

  const { data, error } = await sb
    .from("order_items")
    .select(`
      qty, line_total, name, commission_pct, commission_amount, net_to_seller,
      order:orders!inner(order_no, placed_at)
    `)
    .eq("seller_id", sellerId)
    .gte("orders.placed_at", fromIso)
    .lte("orders.placed_at", toIso)
    .order("orders.placed_at", { ascending: false });
  if (error) throw error;

  type Row = {
    qty: number;
    line_total: number;
    name: string;
    commission_pct: number | null;
    commission_amount: number | null;
    net_to_seller: number | null;
    order: { order_no: string; placed_at: string };
  };
  const rows: EarningsRow[] = ((data ?? []) as unknown as Row[]).map(r => ({
    date: r.order.placed_at,
    order_no: r.order.order_no,
    item_name: r.name,
    qty: r.qty,
    gross: r.line_total,
    commission_pct: r.commission_pct ?? commission_pct,
    commission_amount: r.commission_amount ?? Math.round(r.line_total * commission_pct / 100),
    net: r.net_to_seller ?? Math.round(r.line_total * (1 - commission_pct / 100))
  }));

  const total_gross = rows.reduce((s, r) => s + r.gross, 0);
  const total_commission = rows.reduce((s, r) => s + r.commission_amount, 0);
  const total_net = rows.reduce((s, r) => s + r.net, 0);

  return { rows, total_gross, total_commission, total_net, commission_pct };
}

export async function listPayouts(sellerId: string): Promise<Payout[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("payouts")
    .select("id, period_start, period_end, gross, commission_pct, commission_amount, net, status, paid_at, utr")
    .eq("seller_id", sellerId)
    .order("period_end", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Payout[];
}

// ----------- Seller application ------------------------------------------

export async function submitSellerApplication(
  userId: string,
  body: { business_name: string; contact_phone: string; gst_number?: string; pickup_address: Record<string, string>; reason?: string }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  // Block double-submit while a pending app exists.
  const { data: existing } = await sb
    .from("seller_applications")
    .select("status")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing?.status === "pending") return { ok: false, reason: "already_pending" };

  const { error } = await sb.from("seller_applications").insert({
    user_id: userId,
    business_name: body.business_name,
    contact_phone: body.contact_phone,
    gst_number: body.gst_number ?? null,
    pickup_address: body.pickup_address,
    reason: body.reason ?? null,
    status: "pending"
  });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

export async function getLatestApplication(userId: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("seller_applications")
    .select("status, rejection_reason, reviewed_at, business_name")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as { status: "pending" | "approved" | "rejected"; rejection_reason: string | null; reviewed_at: string | null; business_name: string } | null;
}
