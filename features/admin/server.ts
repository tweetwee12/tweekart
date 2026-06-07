import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { resolveOrCreateBrand, resolveBrandIdBySlug } from "./reference-data";
import { presignDownload } from "@/lib/r2";

// Build the admin-only redirect URL the UI uses to fetch a private file.
// Clicking this hits /api/admin/r2/download, which re-checks admin auth and
// presigns the R2 GET URL at request time — the signed URL itself is never
// embedded in the page.
function adminDownloadHref(key: string): string {
  return `/api/admin/r2/download?key=${encodeURIComponent(key)}`;
}
import type { AdminUserRow, UserRole, UserStatus } from "./users";
export { USER_ROLES, USER_STATUSES } from "./users";
export type { AdminUserRow, UserRole, UserStatus } from "./users";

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
    b2bAwaiting,
    b2bAppsPending,
    reviewsPending,
    returnsRequested
  ] = await Promise.all([
    sb.from("orders").select("total").gte("placed_at", startToday.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startWeek.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startMonth.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "placed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending_payment"),
    sb.from("products").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
    sb.from("seller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("b2b_orders").select("id", { count: "exact", head: true }).eq("status", "verification_pending"),
    sb.from("user_profiles").select("user_id", { count: "exact", head: true }).eq("role", "b2b_buyer").eq("b2b_verified", false),
    sb.from("reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("returns").select("id", { count: "exact", head: true }).eq("status", "requested")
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
      b2b_awaiting_verification: b2bAwaiting.count ?? 0,
      b2b_applications_pending: b2bAppsPending.count ?? 0,
      reviews_pending: reviewsPending.count ?? 0,
      returns_requested: returnsRequested.count ?? 0
    }
  };
}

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

export async function listAdminProducts(status: "pending" | "approved" | "rejected" | "all" | "hidden") {
  const sb = await supabaseServer();
  let q = sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, cod_available, b2b_available, b2b_moq, sku, hsn_code,
      is_catalog_template, rejection_reason, submitted_at, rejected_at,
      seller_id, category_id, created_at
    `)
    .order("created_at", { ascending: false })
    .limit(1000);
  // "hidden" = approved but not visible to buyers (e.g. bulk-imported, awaiting a price).
  if (status === "hidden") q = q.eq("approval_status", "approved").eq("visible", false);
  else if (status !== "all") q = q.eq("approval_status", status);
  const { data, error } = await q;
  if (error) throw error;
  return hydrateSellersAndCategories(sb, (data ?? []) as Array<{ seller_id: string | null; category_id: string | null }>);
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
    specs: Record<string, string>;
    b2b_moq?: number | null;
    sku?: string | null;
    hsn_code?: string | null;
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
    specs: draft.specs,
    sku: draft.sku ?? null,
    hsn_code: draft.hsn_code ?? null,
    b2b_moq: isB2B ? draft.b2b_moq ?? null : null,
    b2b_available: isB2B,
    b2c_available: !isB2B
  };
  if (typeof flags.cod_available === "boolean") update.cod_available = flags.cod_available;
  if (typeof flags.visible === "boolean") update.visible = flags.visible;

  const { error } = await sb.from("products").update(update).eq("id", id);
  if (error) throw error;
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
    commission_pct: 0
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
    specs: Record<string, string>;
    b2b_moq?: number | null;
    sku?: string | null;
    hsn_code?: string | null;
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

  const { data, error } = await sb
    .from("products")
    .insert({
      seller_id: sellerId,
      slug,
      name: draft.name,
      description: draft.description,
      category_id: cat?.id ?? null,
      brand_id,
      condition: draft.condition,
      price,
      mrp: draft.base_price,
      stock: draft.stock,
      images: draft.images,
      specs: draft.specs,
      sku: draft.sku ?? null,
      hsn_code: draft.hsn_code ?? null,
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

  return { id: data.id };
}

// ----------- Sellers -----------------------------------------------------

export async function listAdminSellers() {
  const sb = await supabaseServer();
  // Hydrate user_profiles separately — sellers.user_id has no declared FK
  // to user_profiles.user_id, so PostgREST embedding returns PGRST200.
  const { data: sellers, error } = await sb
    .from("sellers")
    .select("user_id, business_name, commission_pct")
    .order("business_name", { ascending: true });
  if (error) throw error;
  const rows = sellers ?? [];
  if (rows.length === 0) return [];

  const userIds = rows.map(s => s.user_id as string);
  const { data: profiles } = await sb
    .from("user_profiles")
    .select("user_id, role, status")
    .in("user_id", userIds);
  const profileMap = new Map((profiles ?? []).map(p => [p.user_id, p]));

  return rows.map(s => ({
    ...s,
    profile: (profileMap.get(s.user_id as string) ?? null) as
      | { user_id: string; role: string; status: string }
      | null
  }));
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
  // Two URLs are returned:
  //   * download_url — admin route that re-checks auth and redirects to a
  //     freshly-signed GET URL on click. Use this as the link target.
  //   * preview_url — a presigned URL for inline <img> thumbnails. Short TTL
  //     and rendered with referrerPolicy="no-referrer" so the signed URL
  //     does not leak via Referer or page navigations.
  // The raw object key is never sent to the client.
  type ReceiptRow = { id: string; file_url: string; content_type: string; [k: string]: unknown };
  const rows = (data ?? []) as ReceiptRow[];
  return Promise.all(
    rows.map(async row => {
      const isImage = String(row.content_type).startsWith("image/");
      const preview_url = isImage
        ? await presignDownload(row.file_url, 120).catch(() => "")
        : "";
      const { file_url: _key, ...rest } = row;
      return {
        ...rest,
        download_url: adminDownloadHref(row.file_url),
        preview_url
      };
    })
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

// ----------- Users -------------------------------------------------------

export async function listAdminUsers(opts: {
  role?: UserRole | "all";
  status?: UserStatus | "all";
  q?: string;
} = {}): Promise<AdminUserRow[]> {
  const sb = await supabaseServer();
  const admin = supabaseAdmin();

  let pq = sb
    .from("user_profiles")
    .select("user_id, role, status, b2b_verified, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.role && opts.role !== "all") pq = pq.eq("role", opts.role);
  if (opts.status && opts.status !== "all") pq = pq.eq("status", opts.status);
  const { data: profiles, error } = await pq;
  if (error) throw error;

  // Pull emails / last sign-in from auth.users via the service role.
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const byId = new Map<string, { email: string | null; last_sign_in_at: string | null }>();
  for (const u of authPage?.users ?? []) {
    byId.set(u.id, { email: u.email ?? null, last_sign_in_at: u.last_sign_in_at ?? null });
  }

  const rows: AdminUserRow[] = (profiles ?? []).map(p => ({
    user_id: p.user_id,
    email: byId.get(p.user_id)?.email ?? null,
    last_sign_in_at: byId.get(p.user_id)?.last_sign_in_at ?? null,
    role: p.role as UserRole,
    status: p.status as UserStatus,
    b2b_verified: !!p.b2b_verified,
    created_at: p.created_at
  }));

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(r => r.email?.toLowerCase().includes(term) || r.user_id.toLowerCase().includes(term));
}

// ----------- Coupons -----------------------------------------------------

export type CouponKind = "percent" | "flat" | "free_shipping";

export type AdminCouponRow = {
  id: string;
  code: string;
  kind: CouponKind;
  value: number;
  min_subtotal: number;
  max_discount: number | null;
  valid_from: string | null;
  valid_to: string | null;
  usage_limit: number | null;
  per_user_limit: number;
  first_order_only: boolean;
  active: boolean;
  created_at: string;
  redemptions: number;
};

export async function listCoupons(): Promise<AdminCouponRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("coupons")
    .select("id, code, kind, value, min_subtotal, max_discount, valid_from, valid_to, usage_limit, per_user_limit, first_order_only, active, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;

  const coupons = data ?? [];
  if (coupons.length === 0) return [];

  // Tally redemptions per coupon
  const { data: reds } = await sb
    .from("coupon_redemptions")
    .select("coupon_id");
  const tally = new Map<string, number>();
  for (const r of reds ?? []) {
    tally.set(r.coupon_id as string, (tally.get(r.coupon_id as string) ?? 0) + 1);
  }

  return coupons.map(c => ({
    id: c.id,
    code: c.code,
    kind: c.kind as CouponKind,
    value: c.value,
    min_subtotal: c.min_subtotal,
    max_discount: c.max_discount,
    valid_from: c.valid_from,
    valid_to: c.valid_to,
    usage_limit: c.usage_limit,
    per_user_limit: c.per_user_limit,
    first_order_only: c.first_order_only,
    active: c.active,
    created_at: c.created_at,
    redemptions: tally.get(c.id) ?? 0
  }));
}

// ----------- Returns -----------------------------------------------------

export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded";

export type AdminReturnRow = {
  id: string;
  status: ReturnStatus;
  reason: string;
  refund_amount: number | null;
  reviewer_note: string | null;
  created_at: string;
  decided_at: string | null;
  received_at: string | null;
  refunded_at: string | null;
  order: {
    id: string;
    order_no: string;
    total: number;
    status: string;
    payment_status: string;
  } | null;
  user_email: string | null;
};

export async function listAdminReturns(
  status: ReturnStatus | "all" = "requested"
): Promise<AdminReturnRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("returns")
    .select(`
      id, status, reason, refund_amount, reviewer_note,
      created_at, decided_at, received_at, refunded_at, user_id,
      order:orders(id, order_no, total, status, payment_status)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: string; status: ReturnStatus; reason: string;
    refund_amount: number | null; reviewer_note: string | null;
    created_at: string; decided_at: string | null;
    received_at: string | null; refunded_at: string | null; user_id: string;
    order: { id: string; order_no: string; total: number; status: string; payment_status: string }
         | { id: string; order_no: string; total: number; status: string; payment_status: string }[]
         | null;
  }>;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
  );

  return rows.map(r => {
    const order = Array.isArray(r.order) ? r.order[0] ?? null : r.order;
    return {
      id: r.id,
      status: r.status,
      reason: r.reason,
      refund_amount: r.refund_amount,
      reviewer_note: r.reviewer_note,
      created_at: r.created_at,
      decided_at: r.decided_at,
      received_at: r.received_at,
      refunded_at: r.refunded_at,
      order,
      user_email: emailById.get(r.user_id) ?? null
    };
  });
}

// ----------- Reviews moderation -----------------------------------------

export type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: "pending" | "approved" | "rejected";
  verified_purchase: boolean;
  created_at: string;
  product: { id: string; slug: string; name: string } | null;
  user_email: string | null;
  user_id: string;
};

export async function listAdminReviews(
  status: "pending" | "approved" | "rejected" | "all" = "pending"
): Promise<AdminReviewRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("reviews")
    .select(`
      id, rating, title, body, status, verified_purchase, created_at, user_id,
      product:products(id, slug, name)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: string; rating: number; title: string | null; body: string | null;
    status: "pending" | "approved" | "rejected"; verified_purchase: boolean;
    created_at: string; user_id: string;
    product: { id: string; slug: string; name: string } | { id: string; slug: string; name: string }[] | null;
  }>;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
  );

  return rows.map(r => {
    const product = Array.isArray(r.product) ? r.product[0] ?? null : r.product;
    return {
      id: r.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      status: r.status,
      verified_purchase: r.verified_purchase,
      created_at: r.created_at,
      product,
      user_id: r.user_id,
      user_email: emailById.get(r.user_id) ?? null
    };
  });
}

// ----------- B2B applications -------------------------------------------

export type B2BApplicationRow = {
  user_id: string;
  email: string | null;
  status: "pending" | "verified";
  applied_at: string;
  verified_at: string | null;
};

export async function listB2BApplications(
  status: "pending" | "verified" | "all" = "pending"
): Promise<B2BApplicationRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("user_profiles")
    .select("user_id, b2b_verified, created_at")
    .eq("role", "b2b_buyer")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status === "pending") q = q.eq("b2b_verified", false);
  else if (status === "verified") q = q.eq("b2b_verified", true);
  const { data, error } = await q;
  if (error) throw error;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const authById = new Map(
    (authPage?.users ?? []).map(u => [u.id, { email: u.email ?? null, created_at: u.created_at }])
  );

  return (data ?? []).map(p => ({
    user_id: p.user_id,
    email: authById.get(p.user_id)?.email ?? null,
    status: p.b2b_verified ? "verified" : "pending",
    applied_at: p.created_at,
    verified_at: null
  }));
}

// ----------- Audit log ---------------------------------------------------

export type AuditLogRow = {
  id: string;
  actor_user_id: string;
  actor_email: string | null;
  entity_type: string;
  entity_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export async function listAuditLogs(opts: {
  entity_type?: string;
  action?: string;
  // ISO date strings (yyyy-mm-dd). Inclusive on both ends.
  from?: string;
  to?: string;
  limit?: number;
} = {}): Promise<AuditLogRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("audit_logs")
    .select("id, actor_user_id, entity_type, entity_id, action, payload, created_at")
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.entity_type) q = q.eq("entity_type", opts.entity_type);
  if (opts.action) q = q.eq("action", opts.action);
  if (opts.from) q = q.gte("created_at", `${opts.from}T00:00:00Z`);
  if (opts.to)   q = q.lte("created_at", `${opts.to}T23:59:59Z`);
  const { data, error } = await q;
  if (error) throw error;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
  );

  return (data ?? []).map(r => ({
    id: r.id,
    actor_user_id: r.actor_user_id,
    actor_email: emailById.get(r.actor_user_id) ?? null,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    action: r.action,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    created_at: r.created_at
  }));
}
