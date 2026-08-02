import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";

// ----------- Customer master sheet ----------------------------------------
// One unified sheet for every buyer — B2C customers and B2B buyers alike, no
// separate B2B-only / B2C-only views. Per customer: contact + KYC, wishlist
// (count + which products), and order history (lifetime and this month).
// Supersedes the old B2B-only buyer sheet.

export type CustomerMasterRow = {
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: "customer" | "b2b_buyer";
  status: "active" | "suspended" | "pending";
  b2b_verified: boolean;
  gst_number: string | null;
  city: string | null;
  state: string | null;
  created_at: string;
  wishlist_count: number;
  wishlist_products: string[];
  orders_count: number;
  total_spent: number;
  monthly_orders_count: number;
  monthly_spent: number;
  last_order_at: string | null;
};

// B2B orders settle by verified bank receipt — count them as "spend" once the
// order has cleared verification, same cutoff used by the plain Users sheet
// (features/admin/server/users.ts).
const B2B_PAID_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered"];

export async function getCustomerMasterSheet(opts: { q?: string } = {}): Promise<CustomerMasterRow[]> {
  const sb = await supabaseServer();
  const startMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const { data: profiles, error } = await sb
    .from("user_profiles")
    .select("user_id, role, status, b2b_verified, gst_number, created_at")
    .in("role", ["customer", "b2b_buyer"])
    .order("created_at", { ascending: false });
  if (error) throw error;
  const base = profiles ?? [];
  if (base.length === 0) return [];

  const ids = base.map(p => p.user_id as string);

  const [addrRes, wishlistRes, b2cOrdersRes, b2bOrdersRes, emailById] = await Promise.all([
    sb.from("addresses").select("user_id, name, phone, city, state").in("user_id", ids).order("is_default", { ascending: false }),
    sb
      .from("wishlist_items")
      .select("user_id, product:products(name)")
      .in("user_id", ids),
    sb.from("orders").select("user_id, total, placed_at").eq("payment_status", "paid").in("user_id", ids),
    sb.from("b2b_orders").select("user_id, total, submitted_at, created_at").in("status", B2B_PAID_STATUSES).in("user_id", ids),
    getAuthEmailMap()
  ]);

  // Default address per buyer — first row wins per user_id (is_default desc).
  const contactById = new Map<string, { name: string | null; phone: string | null; city: string | null; state: string | null }>();
  for (const a of (addrRes.data ?? []) as Array<{ user_id: string; name: string; phone: string; city: string; state: string }>) {
    if (!contactById.has(a.user_id)) {
      contactById.set(a.user_id, { name: a.name, phone: a.phone, city: a.city, state: a.state });
    }
  }

  // Wishlist: count + product names per user. `product` embeds as an object
  // for this 1:1-per-row join; guard against the array shape PostgREST can
  // also return.
  type WishlistRow = { user_id: string; product: { name: string } | { name: string }[] | null };
  const wishlistById = new Map<string, { count: number; products: string[] }>();
  for (const w of (wishlistRes.data ?? []) as WishlistRow[]) {
    const agg = wishlistById.get(w.user_id) ?? { count: 0, products: [] };
    agg.count += 1;
    const name = Array.isArray(w.product) ? w.product[0]?.name : w.product?.name;
    if (name) agg.products.push(name);
    wishlistById.set(w.user_id, agg);
  }

  // Orders: lifetime + this-month, combined across B2C and B2B channels.
  type OrderAgg = { count: number; total: number; monthly_count: number; monthly_total: number; last_at: string | null };
  const orderById = new Map<string, OrderAgg>();
  const addOrder = (userId: string, total: number, at: string | null) => {
    const agg = orderById.get(userId) ?? { count: 0, total: 0, monthly_count: 0, monthly_total: 0, last_at: null };
    agg.count += 1;
    agg.total += total;
    if (at && at >= startMonth) {
      agg.monthly_count += 1;
      agg.monthly_total += total;
    }
    if (at && (!agg.last_at || at > agg.last_at)) agg.last_at = at;
    orderById.set(userId, agg);
  };
  for (const o of (b2cOrdersRes.data ?? []) as Array<{ user_id: string; total: number; placed_at: string | null }>) {
    addOrder(o.user_id, o.total, o.placed_at);
  }
  for (const o of (b2bOrdersRes.data ?? []) as Array<{ user_id: string; total: number; submitted_at: string | null; created_at: string }>) {
    addOrder(o.user_id, o.total, o.submitted_at ?? o.created_at);
  }

  const rows: CustomerMasterRow[] = base.map(p => {
    const contact = contactById.get(p.user_id as string);
    const wishlist = wishlistById.get(p.user_id as string) ?? { count: 0, products: [] };
    const orders = orderById.get(p.user_id as string) ?? { count: 0, total: 0, monthly_count: 0, monthly_total: 0, last_at: null };
    return {
      user_id: p.user_id as string,
      name: contact?.name ?? null,
      email: emailById.get(p.user_id as string) ?? null,
      phone: contact?.phone ?? null,
      role: p.role as CustomerMasterRow["role"],
      status: p.status as CustomerMasterRow["status"],
      b2b_verified: !!p.b2b_verified,
      gst_number: p.gst_number,
      city: contact?.city ?? null,
      state: contact?.state ?? null,
      created_at: p.created_at as string,
      wishlist_count: wishlist.count,
      wishlist_products: wishlist.products,
      orders_count: orders.count,
      total_spent: orders.total,
      monthly_orders_count: orders.monthly_count,
      monthly_spent: orders.monthly_total,
      last_order_at: orders.last_at
    };
  });

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(
    r =>
      r.name?.toLowerCase().includes(term) ||
      r.email?.toLowerCase().includes(term) ||
      r.phone?.toLowerCase().includes(term) ||
      r.gst_number?.toLowerCase().includes(term)
  );
}
