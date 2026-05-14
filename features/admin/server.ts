import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { presignDownload } from "@/lib/r2";

const ALLOWED_ORDER_STATUSES = [
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled"
] as const;
export type AdminOrderStatus = (typeof ALLOWED_ORDER_STATUSES)[number];

export function isAllowedOrderStatus(s: string): s is AdminOrderStatus {
  return (ALLOWED_ORDER_STATUSES as readonly string[]).includes(s);
}

// ----------- Dashboard ---------------------------------------------------

export async function getAdminDashboard() {
  const sb = await supabaseServer();
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startWeek = new Date(now);
  startWeek.setDate(now.getDate() - 7);
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    revToday,
    revWeek,
    revMonth,
    ordersPlaced,
    ordersConfirmed,
    ordersAwaitingPay,
    productsPending,
    sellerAppsPending,
    b2bAwaiting
  ] = await Promise.all([
    sb.from("orders").select("total").gte("placed_at", startToday.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startWeek.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startMonth.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "placed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending_payment"),
    sb.from("products").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
    sb.from("seller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("b2b_orders").select("id", { count: "exact", head: true }).eq("status", "verification_pending")
  ]);

  const sumTotal = (rows: { total: number }[] | null) => (rows ?? []).reduce((s, r) => s + r.total, 0);

  return {
    revenue: {
      today: sumTotal(revToday.data),
      week: sumTotal(revWeek.data),
      month: sumTotal(revMonth.data)
    },
    orders: {
      placed: ordersPlaced.count ?? 0,
      confirmed: ordersConfirmed.count ?? 0,
      awaiting_payment: ordersAwaitingPay.count ?? 0
    },
    alerts: {
      products_pending: productsPending.count ?? 0,
      seller_applications_pending: sellerAppsPending.count ?? 0,
      b2b_awaiting_verification: b2bAwaiting.count ?? 0
    }
  };
}

// ----------- Products ----------------------------------------------------

export async function listAdminProducts(status: "pending" | "approved" | "rejected" | "all") {
  const sb = await supabaseServer();
  let q = sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      seller:sellers(user_id, business_name),
      category:categories(name)
    `)
    .order("submitted_at", { ascending: false })
    .limit(60);
  if (status !== "all") q = q.eq("approval_status", status);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

export async function getAdminProduct(id: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      seller:sellers(user_id, business_name),
      category:categories(name)
    `)
    .eq("id", id)
    .maybeSingle();
  return data;
}

// ----------- Sellers -----------------------------------------------------

export async function listAdminSellers() {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("sellers")
    .select(`
      user_id, business_name, commission_pct,
      profile:user_profiles!inner(user_id, role, status)
    `)
    .order("business_name", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function listSellerApplications(status: "pending" | "approved" | "rejected" | "all") {
  const sb = await supabaseServer();
  let q = sb
    .from("seller_applications")
    .select("id, user_id, business_name, contact_phone, gst_number, pickup_address, reason, status, rejection_reason, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

// ----------- Orders ------------------------------------------------------

export async function listAdminOrders(opts: { status?: string; type?: "b2c" | "b2b" | "all"; q?: string }) {
  const sb = await supabaseServer();
  const type = opts.type ?? "all";

  const b2cPromise = type === "b2b" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("orders")
      .select("id, order_no, status, payment_status, payment_method, total, placed_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2c" as const })) };
      });

  const b2bPromise = type === "b2c" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("b2b_orders")
      .select("id, order_no, status, total, submitted_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2b" as const, placed_at: r.submitted_at, payment_status: null, payment_method: "bank_transfer" })) };
      });

  const [b2c, b2b] = await Promise.all([b2cPromise, b2bPromise]);
  const merged = [...(b2c.data ?? []), ...(b2b.data ?? [])].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at))
  );
  if (opts.q) {
    const term = opts.q.toLowerCase();
    return merged.filter(r => String(r.order_no ?? "").toLowerCase().includes(term));
  }
  return merged;
}

// ----------- Finance: B2B payments --------------------------------------

export async function listPendingB2BPayments() {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("b2b_payment_receipts")
    .select(`
      id, file_url, file_name, file_size, content_type, payer_note, status, uploaded_at,
      order:b2b_orders!inner(id, order_no, total, user_id, status)
    `)
    .eq("status", "verification_pending")
    .order("uploaded_at", { ascending: true })
    .limit(50);
  if (error) throw error;

  // `file_url` holds the R2 object KEY (receipts live in the private bucket).
  // Swap it for a short-lived signed GET URL so the reviewer can open it —
  // the raw key is never sent to the client.
  type ReceiptRow = { id: string; file_url: string; [k: string]: unknown };
  const rows = (data ?? []) as ReceiptRow[];
  return Promise.all(
    rows.map(async row => ({
      ...row,
      file_url: await presignDownload(row.file_url).catch(() => "")
    }))
  );
}

// ----------- Finance: Payouts --------------------------------------------

export async function listPayouts(status: "payable" | "processing" | "paid" | "all" = "payable") {
  const sb = await supabaseServer();
  let q = sb
    .from("payouts")
    .select("id, seller_id, period_start, period_end, gross, commission_pct, commission_amount, net, status, utr, paid_at")
    .order("period_end", { ascending: false })
    .limit(100);
  if (status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return data ?? [];
}

// ----------- Finance: Agent withdrawals ----------------------------------

export async function listAgentWithdrawals(status: "pending" | "approved" | "paid" | "rejected" | "all" = "pending") {
  const sb = await supabaseServer();
  let q = sb
    .from("agent_withdrawals")
    .select("id, agent_id, amount, destination, status, requested_at, reviewer_note, utr, paid_at")
    .order("requested_at", { ascending: false })
    .limit(100);
  if (status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return data ?? [];
}

// ----------- CMS ---------------------------------------------------------

export async function listAllCmsSections(surface: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("id, surface, slot, kind, position, active, payload, updated_at")
    .eq("surface", surface)
    .order("position", { ascending: true });
  return data ?? [];
}

export async function listBanners() {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("banners")
    .select("*")
    .order("placement", { ascending: true })
    .order("position", { ascending: true });
  return data ?? [];
}
