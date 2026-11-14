import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { resolveBrandIdBySlug, generateProductCode, saveProductVariants } from "@/features/admin/reference-data";
import { validateSellerReferralCode } from "@/features/agent/server";
import { getSellerProfile } from "./auth";
import { liveIdentity } from "./profile";
import { getGstVerification, isTrustworthyVerification } from "./gst";
import { checkGstinRegister } from "./gstin-register";
import { gstRegisterVerdict } from "@/lib/gst/register";
import { isValidEnrolmentId, normalizeEnrolmentId } from "@/lib/gst/enrolment";
import { hasGoogleIdentity, isGstVerificationRequired, isEmailSignupAllowed } from "./signup-settings";
import { LOW_STOCK_THRESHOLD, SELLER_PAGE_SIZE, validateTierLadder, listingStatusOf, packageErrors, type PackageDraft } from "./types";
import { sortTiers } from "@/features/b2b/pricing";
import { MAX_VARIANT_GROUP_SIZE } from "@/lib/variant-group";
import { SELLER_AGREEMENT_VERSION } from "@/lib/policies";
import type { SizeChart } from "@/lib/size-chart";
import { DEFAULT_RETURN_POLICY, DEFAULT_RETURN_WINDOW_DAYS, type ReturnPolicy } from "@/lib/return-policy";
import { PACKAGE_MISSING_FILTER, toPackageNumber, type PackageSize } from "@/lib/shipping-package";
import { toWarrantyMonths } from "@/lib/warranty";
import { isValidPincode } from "@/lib/pincode";
import { checkAlternatePhone } from "@/lib/phone";
import { checkPickupServiceability } from "@/lib/serviceability";
import { resolveAddressState } from "@/lib/address-state";
import {
  effectiveStatus,
  getConsignment,
  parcelCancellations,
  transitionConsignment,
  type FulfilmentStatus
} from "@/features/shipping/consignments";
import type { PriceTier } from "@/features/b2b/types";
import type {
  CatalogTemplate,
  DashboardSummary,
  EarningsRow,
  OrderFilter,
  Paged,
  Payout,
  ProductDraft,
  ProductFilter,
  SellerB2BProduct,
  SellerInventoryFilter,
  SellerInventoryRow,
  SellerInventoryView,
  SellerOrder,
  SellerOrderDetail,
  SellerOrderItem,
  SellerOrderItemLine,
  SellerOrderStatus,
  SellerReturn,
  SellerReturnStatus,
  SellerProduct,
  SellerGrowthPoint,
  SellerGrowthReport,
  VariationSource
} from "./types";

// ----------- Dashboard ---------------------------------------------------

export async function getDashboardSummary(sellerId: string): Promise<DashboardSummary> {
  const sb = await supabaseServer();
  const since30 = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  // Midnight in India — the server's own midnight is UTC (5:30 am IST).
  const IST_MS = 330 * 60_000;
  const startToday = new Date(Date.now() + IST_MS);
  startToday.setUTCHours(0, 0, 0, 0);
  const startTodayIst = new Date(startToday.getTime() - IST_MS);

  const [revenueRes, ordersTodayRes, payoutsRes, lowStockRes, rejectionsRes] = await Promise.all([
    sb
      .from("order_items")
      .select("net_to_seller, orders!inner(placed_at)")
      .eq("seller_id", sellerId)
      .neq("fulfilment_status", "cancelled")
      .gte("orders.placed_at", since30),
    sb
      .from("order_items")
      .select("id, orders!inner(placed_at, status)")
      .eq("seller_id", sellerId)
      .neq("fulfilment_status", "cancelled")
      .gte("orders.placed_at", startTodayIst.toISOString()),
    // What Tweekart owes the seller now: the ledger balance (083) — the same
    // figure as Payments. The old payouts-table sum dropped "processing" and
    // ignored everything not yet put into a payout.
    supabaseAdmin().rpc("seller_wallet", { p_seller_id: sellerId }),
    sb
      .from("products")
      .select("id, name, slug, stock")
      .eq("seller_id", sellerId)
      .eq("approval_status", "approved")
      .lt("stock", LOW_STOCK_THRESHOLD)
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
  const pending_payouts = Number((payoutsRes.data as { balance?: number | string } | null)?.balance ?? 0);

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

const SELLER_PRODUCT_SELECT = `
  id, slug, name, condition, price, mrp, stock, images, videos, sku, hsn_code,
  approval_status, visible, rejection_reason, submitted_at, rejected_at,
  variant_group_id, variant_label,
  package_weight_kg, package_length_cm, package_width_cm, package_height_cm,
  category:categories(name)
`;

type PackageCols = {
  package_weight_kg: number | string | null;
  package_length_cm: number | string | null;
  package_width_cm: number | string | null;
  package_height_cm: number | string | null;
};

type ProductRow = SellerProduct & PackageCols & { category: { name: string } | null };
const mapProduct = ({
  package_weight_kg,
  package_length_cm,
  package_width_cm,
  package_height_cm,
  ...p
}: ProductRow): SellerProduct => ({
  ...p,
  category: p.category?.name ?? "",
  package_missing: [package_weight_kg, package_length_cm, package_width_cm, package_height_cm].some(v => v == null)
});

/**
 * How many of a seller's listings (live or awaiting review) have no package
 * size — each one is charged the flat delivery fee and cannot be booked with
 * Ekart until the seller adds it.
 */
export async function countProductsMissingPackage(sellerId: string): Promise<number> {
  const sb = await supabaseServer();
  const { count } = await sb
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", sellerId)
    .neq("approval_status", "rejected")
    .or(PACKAGE_MISSING_FILTER);
  return count ?? 0;
}

// Full list (no pagination) — used by the /api/seller/products endpoint.
export async function listSellerProducts(sellerId: string): Promise<SellerProduct[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(SELLER_PRODUCT_SELECT)
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as ProductRow[]).map(mapProduct);
}

// Paginated + filtered list for the seller Products page. Search, status filter,
// and paging are all pushed into the DB (no grouping to complicate it).
export async function listSellerProductsPage(
  sellerId: string,
  filter: ProductFilter = {}
): Promise<Paged<SellerProduct>> {
  const sb = await supabaseServer();
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = SELLER_PAGE_SIZE;
  const from = (page - 1) * pageSize;

  let query = sb
    .from("products")
    .select(SELLER_PRODUCT_SELECT, { count: "exact" })
    .eq("seller_id", sellerId);

  if (filter.status && filter.status !== "all") query = query.eq("approval_status", filter.status);
  const term = filter.q?.trim();
  if (term) query = query.ilike("name", `%${term}%`);
  if (filter.missingPackage) query = query.neq("approval_status", "rejected").or(PACKAGE_MISSING_FILTER);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw error;

  const rows = ((data ?? []) as unknown as ProductRow[]).map(mapProduct);
  return { rows, total: count ?? rows.length, page, pageSize };
}

export async function getSellerProduct(sellerId: string, id: string): Promise<SellerProduct | null> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images, videos, sku, hsn_code,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      variant_group_id, variant_label,
      category:categories(name)
    `)
    .eq("seller_id", sellerId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as SellerProduct & { category: { name: string } | null };
  return { ...row, category: row.category?.name ?? "" };
}

// Catalog picker source: admin-promoted templates only (approved + is_catalog_template),
// ordered by name. Optional case-insensitive name search.
export async function listCatalogTemplates(q?: string): Promise<CatalogTemplate[]> {
  const sb = await supabaseServer();
  let query = sb
    .from("products")
    .select(`
      id, name, description, condition, hsn_code, images, specs, is_catalog_template,
      category:categories(slug)
    `)
    .eq("approval_status", "approved")
    .eq("is_catalog_template", true)
    .order("name", { ascending: true })
    .limit(50);
  const term = q?.trim();
  if (term) query = query.ilike("name", `%${term}%`);
  const { data, error } = await query;
  if (error) throw error;
  type Row = Omit<CatalogTemplate, "category_slug"> & { category: { slug: string } | null };
  return ((data ?? []) as unknown as Row[]).map(({ category, ...r }) => ({
    ...r,
    description: r.description ?? "",
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {},
    category_slug: category?.slug ?? ""
  }));
}

// ---------------------------------------------------------------------------
// Variant groups (migration 051) — sibling listings of the same item in a
// different variation. See lib/supabase/migrations/051 for why these are
// separate products rather than rows in product_variants.
// ---------------------------------------------------------------------------

/**
 * Everything the Add-variation form needs about the listing being copied:
 * the descriptive fields to pre-fill, plus how much room the family has left.
 *
 * Scoped to `sellerId`, so a seller cannot seed a variation from — or attach
 * one to — someone else's listing by guessing an id.
 */
export async function getVariationSource(
  sellerId: string,
  productId: string
): Promise<VariationSource | null> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, name, description, condition, hsn_code, images, videos, specs, price, mrp, stock,
      b2b_available, b2b_moq, variant_group_id, variant_label,
      package_size, package_length_cm, package_width_cm, package_height_cm, package_weight_kg,
      warranty_months, size_chart, return_policy, return_window_days,
      brand:brands(slug), category:categories(slug)
    `)
    .eq("seller_id", sellerId)
    .eq("id", productId)
    .maybeSingle();
  // Throw rather than fold into the `null` return: null means "not this
  // seller's product" and the caller acts on that by quietly showing the
  // ordinary Add-product flow. A real query failure — most likely migration
  // 051 not applied in this environment, so variant_group_id doesn't exist —
  // would otherwise be indistinguishable from it, and send the seller off to
  // debug an ownership problem they don't have.
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as {
    id: string; name: string; description: string | null; condition: "new" | "refurbished";
    hsn_code: string | null; images: string[] | null; videos: string[] | null;
    specs: Record<string, string> | null; price: number; mrp: number; stock: number;
    b2b_available: boolean; b2b_moq: number | null;
    package_size: PackageSize | null;
    package_length_cm: number | string | null; package_width_cm: number | string | null;
    package_height_cm: number | string | null; package_weight_kg: number | string | null;
    warranty_months: number | null;
    size_chart: SizeChart | null; return_policy: ReturnPolicy; return_window_days: number;
    variant_group_id: string | null; variant_label: string | null;
    brand: { slug: string } | null; category: { slug: string } | null;
  };

  // A standalone listing is a family of one — it just hasn't been stamped
  // with a group id yet (that happens on the first variation, below).
  const groupSize = row.variant_group_id ? await countVariantGroup(row.variant_group_id) : 1;

  return {
    id: row.id,
    name: row.name,
    description: row.description ?? "",
    category_slug: row.category?.slug ?? "",
    brand_slug: row.brand?.slug ?? null,
    condition: row.condition,
    channel: row.b2b_available ? "b2b" : "b2c",
    hsn_code: row.hsn_code,
    images: row.images ?? [],
    videos: row.videos ?? [],
    specs: row.specs ?? {},
    base_price: row.mrp,
    discount_price: row.price < row.mrp ? row.price : null,
    b2b_moq: row.b2b_moq,
    // numeric columns arrive as strings from PostgREST; Number(null) is 0, so
    // the null has to survive the cast or a missing package would read as a
    // zero-sized box the form then pre-fills.
    package_size: row.package_size,
    package_length_cm: toPackageNumber(row.package_length_cm),
    package_width_cm: toPackageNumber(row.package_width_cm),
    package_height_cm: toPackageNumber(row.package_height_cm),
    package_weight_kg: toPackageNumber(row.package_weight_kg),
    // Integer column, so no string round-trip to undo — but null still has to
    // survive as null (see toWarrantyMonths): a source listing that never
    // stated a warranty must reopen the form unanswered, not at "No warranty".
    warranty_months: toWarrantyMonths(row.warranty_months),
    // A new size or colour of the same garment keeps its chart and terms.
    size_chart: row.size_chart,
    return_policy: row.return_policy,
    return_window_days: row.return_window_days,
    variant_group_id: row.variant_group_id,
    variant_label: row.variant_label,
    group_size: groupSize,
    slots_left: Math.max(0, MAX_VARIANT_GROUP_SIZE - groupSize)
  };
}

/** How many listings currently share a group id. Counts every status. */
async function countVariantGroup(groupId: string): Promise<number> {
  const sb = await supabaseServer();
  const { count, error } = await sb
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("variant_group_id", groupId);
  if (error) throw error;
  return count ?? 0;
}

/**
 * Resolve the group id a new variation should join, stamping one onto the
 * source listing the first time it gains a sibling.
 *
 * Counts BEFORE inserting and refuses at the cap, so the seller gets a clear
 * error instead of a sixth listing the storefront strip would then hide.
 *
 * `sourceLabel` names the ORIGINAL listing's variation. It is only consulted
 * when the source has no label yet — i.e. on the first variation, when the
 * original is being turned from a standalone product into a family member
 * and has nothing to show under its own thumbnail. The form collects it in
 * the same submit, so a family is never left with an unlabelled thumbnail.
 */
async function resolveVariantGroup(sellerId: string, sourceId: string, sourceLabel: string | null): Promise<string> {
  const source = await getVariationSource(sellerId, sourceId);
  if (!source) throw new Error("variation_source_not_found");
  if (source.slots_left <= 0) throw new Error("variant_group_full");

  // Two independent facts about the source, each needing its own patch. They
  // are NOT the same condition, and an earlier version of this function got
  // that wrong: it returned as soon as a group id existed, silently dropping
  // the label. A source can hold a group id and still have no label of its
  // own — it happens whenever the first variation was submitted with the
  // "Name for the original" box left blank — and the form asks again on the
  // next variation precisely because the label is what's missing. Returning
  // early there threw the seller's answer away every time, leaving the
  // original permanently unlabelled with no way to fix it.
  const groupId = source.variant_group_id ?? randomUUID();
  const label = sourceLabel?.trim() || null;
  const patch: { variant_group_id?: string; variant_label?: string } = {};
  if (!source.variant_group_id) patch.variant_group_id = groupId;
  if (!source.variant_label && label) patch.variant_label = label;
  if (Object.keys(patch).length === 0) return groupId;

  const sb = await supabaseServer();
  const { error } = await sb.from("products").update(patch).eq("id", sourceId).eq("seller_id", sellerId);
  if (error) throw error;
  return groupId;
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
  const [{ data: cat }, brand_id] = await Promise.all([
    sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle(),
    resolveBrandIdBySlug(draft.brand_slug)
  ]);
  const price = draft.discount_price ?? draft.base_price;
  const slug = `${slugify(draft.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const isB2B = draft.channel === "b2b";
  const product_code = await generateProductCode(sellerId, cat?.id ?? null);
  // Joining a variation group (migration 051). Resolved BEFORE the insert so a
  // full group is refused without leaving a half-built listing behind. The
  // reverse failure — group minted, insert then throws — leaves the source
  // alone in a group of one, which every reader treats as standalone.
  const variant_group_id = draft.variant_of
    ? await resolveVariantGroup(sellerId, draft.variant_of, draft.source_variant_label ?? null)
    : null;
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
      // Shipping package (migration 056). Non-null by the time it gets here —
      // validateProductDraft rejects a draft missing any of the four.
      package_size: draft.package_size ?? null,
      package_length_cm: draft.package_length_cm ?? null,
      package_width_cm: draft.package_width_cm ?? null,
      package_height_cm: draft.package_height_cm ?? null,
      package_weight_kg: draft.package_weight_kg ?? null,
      // Warranty (migration 058). Null for every category that is not asked
      // for one — the form sends null rather than omitting the field, so a
      // listing moved out of electronics stops claiming a warranty.
      warranty_months: draft.warranty_months ?? null,
      size_chart: draft.size_chart ?? null,
      return_policy: draft.return_policy ?? DEFAULT_RETURN_POLICY,
      return_window_days: draft.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS,
      b2b_moq: isB2B ? draft.b2b_moq ?? null : null,
      b2b_available: isB2B,
      b2c_available: !isB2B,
      variant_group_id,
      variant_label: variant_group_id ? draft.variant_label ?? null : null,
      approval_status: "pending",
      visible: false,
      submitted_at: new Date().toISOString()
    })
    .select("id")
    .single();
  if (error || !data) throw error;
  await saveProductVariants(data.id, draft.variants);
  return { id: data.id };
}

export async function resubmitSellerProduct(
  sellerId: string,
  id: string,
  draft: ProductDraft
): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const sb = await supabaseServer();
  const [{ data: cat }, brand_id] = await Promise.all([
    sb.from("categories").select("id").eq("slug", draft.category_slug).maybeSingle(),
    resolveBrandIdBySlug(draft.brand_slug)
  ]);
  const price = draft.discount_price ?? draft.base_price;
  const isB2B = draft.channel === "b2b";
  const { data: updated, error } = await sb
    .from("products")
    .update({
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
      // Shipping package (migration 056). Non-null by the time it gets here —
      // validateProductDraft rejects a draft missing any of the four.
      package_size: draft.package_size ?? null,
      package_length_cm: draft.package_length_cm ?? null,
      package_width_cm: draft.package_width_cm ?? null,
      package_height_cm: draft.package_height_cm ?? null,
      package_weight_kg: draft.package_weight_kg ?? null,
      // Warranty (migration 058). Null for every category that is not asked
      // for one — the form sends null rather than omitting the field, so a
      // listing moved out of electronics stops claiming a warranty.
      warranty_months: draft.warranty_months ?? null,
      size_chart: draft.size_chart ?? null,
      return_policy: draft.return_policy ?? DEFAULT_RETURN_POLICY,
      return_window_days: draft.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS,
      b2b_moq: isB2B ? draft.b2b_moq ?? null : null,
      b2b_available: isB2B,
      b2c_available: !isB2B,
      // Only written when the caller actually supplied one. The seller edit
      // form renders this field solely for a listing already in a variation
      // group (migration 051); the admin and agent edit surfaces never send
      // it, and writing an unconditional `null` here would silently wipe the
      // variation label every time one of them saved. `variant_group_id` is
      // never touched on update — a listing does not change family through
      // the edit form.
      ...(draft.variant_label != null ? { variant_label: draft.variant_label } : {}),
      approval_status: "pending",
      visible: false,
      rejection_reason: null,
      rejected_at: null,
      submitted_at: new Date().toISOString()
    })
    .eq("id", id)
    .eq("seller_id", sellerId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  // No row matched: the listing is not this seller's (or does not exist).
  // Stop before the variants — saveProductVariants writes by product id alone,
  // and a listing's variants set its stock (migration 046) and checkout price
  // (047), so running it here would let any seller rewrite anyone's listing.
  if (!updated) return { ok: false, reason: "not_found" };
  await saveProductVariants(id, draft.variants);
  return { ok: true };
}

// ----------- Orders ------------------------------------------------------

// Most-recent order_items scanned per seller for the order views. Orders group
// items in-app, so pagination/search run over this window rather than the whole
// table — see Paged.windowed. Generous enough that real sellers page freely.
const SELLER_ORDER_WINDOW = 500;

// Fetch this seller's order_items (optionally filtered by order status/date),
// group them into per-order rows, and annotate each with buyer-return status.
// Shared by the array, paged, and returns views. Search is applied by callers
// on the grouped rows (it spans order_no + item names, awkward to express in
// one PostgREST filter).
async function groupedSellerOrders(
  sellerId: string,
  filter: Pick<OrderFilter, "status" | "from" | "to"> = {}
): Promise<SellerOrder[]> {
  const sb = await supabaseServer();
  let query = sb
    .from("order_items")
    .select(`
      id, qty, unit_price, line_total, name, variant_attributes, fulfilment_status,
      order:orders!inner(id, order_no, status, placed_at, address_snapshot)
    `)
    .eq("seller_id", sellerId);

  // Status is this seller's parcel status (067), not the order's: another
  // seller shipping their box does not ship this one.
  if (filter.status && filter.status !== "all") {
    query = query.eq("fulfilment_status", filter.status);
    if (filter.status !== "cancelled") query = query.not("orders.status", "in", "(pending_payment,cancelled,rejected)");
  }
  if (filter.from) query = query.gte("orders.placed_at", `${filter.from}T00:00:00`);
  if (filter.to) query = query.lte("orders.placed_at", `${filter.to}T23:59:59.999`);

  const { data, error } = await query
    .order("placed_at", { referencedTable: "orders", ascending: false })
    .limit(SELLER_ORDER_WINDOW);
  if (error) throw error;

  type Row = {
    id: string;
    qty: number;
    unit_price: number;
    line_total: number;
    name: string;
    variant_attributes: Record<string, string> | null;
    fulfilment_status: string;
    order: {
      id: string;
      order_no: string;
      status: SellerOrderStatus;
      placed_at: string;
      address_snapshot: { city: string };
    };
  };
  const rows = (data ?? []) as unknown as Row[];

  // Group by order_id — multiple items from the same seller in one order
  // collapse to a single row with nested items (one parcel).
  const groups = new Map<string, SellerOrder>();
  for (const r of rows) {
    const existing = groups.get(r.order.id);
    const line: SellerOrderItemLine = {
      id: r.id,
      product_name: r.name,
      qty: r.qty,
      unit_price: r.unit_price,
      line_total: r.line_total,
      variant_attributes: r.variant_attributes ?? null
    };
    if (existing) {
      existing.items.push(line);
      existing.total_for_seller += r.line_total;
    } else {
      groups.set(r.order.id, {
        order_id: r.order.id,
        order_no: r.order.order_no,
        status: effectiveStatus(r.order.status, r.fulfilment_status),
        buyer_city: r.order.address_snapshot?.city ?? "—",
        placed_at: r.order.placed_at,
        items: [line],
        total_for_seller: r.line_total,
        return_status: "none"
      });
    }
  }

  // Pull return status for these orders so the seller knows if buyer raised one.
  const orderIds = Array.from(groups.keys());
  if (orderIds.length > 0) {
    const { data: returns } = await sb
      .from("returns")
      .select("order_id, status")
      .in("order_id", orderIds);
    type ReturnRow = { order_id: string; status: string };
    const returnByOrder = new Map<string, string>();
    for (const ret of (returns ?? []) as ReturnRow[]) {
      // Prefer the latest/non-rejected if multiple — rare with current schema.
      const prev = returnByOrder.get(ret.order_id);
      if (!prev || prev === "rejected") returnByOrder.set(ret.order_id, ret.status);
    }
    for (const [orderId, group] of groups) {
      const rstatus = returnByOrder.get(orderId);
      if (rstatus && ["requested", "approved", "received", "refunded", "rejected"].includes(rstatus)) {
        group.return_status = rstatus as SellerReturnStatus;
      }
    }
  }

  return Array.from(groups.values()).sort(
    (a, b) => new Date(b.placed_at).getTime() - new Date(a.placed_at).getTime()
  );
}

// Search across order number + item names on the grouped rows.
function applyOrderSearch(orders: SellerOrder[], q?: string): SellerOrder[] {
  const term = q?.trim().toLowerCase();
  if (!term) return orders;
  return orders.filter(
    o => o.order_no.toLowerCase().includes(term) || o.items.some(i => i.product_name.toLowerCase().includes(term))
  );
}

// Full list (no pagination) — used by the /api/seller/orders endpoint.
export async function listSellerOrders(sellerId: string): Promise<SellerOrder[]> {
  return groupedSellerOrders(sellerId);
}

// Full filtered list (no pagination) — for the CSV export, which downloads every
// matching order in the scan window, not just the current page.
export async function listSellerOrdersFiltered(
  sellerId: string,
  filter: Omit<OrderFilter, "page"> = {}
): Promise<SellerOrder[]> {
  return applyOrderSearch(await groupedSellerOrders(sellerId, filter), filter.q);
}

// Paginated + filtered list for the seller Orders page. Status/date filters run
// in the DB; search (order_no or item name) runs on the grouped rows.
export async function listSellerOrdersPage(
  sellerId: string,
  filter: OrderFilter = {}
): Promise<Paged<SellerOrder>> {
  const all = await groupedSellerOrders(sellerId, filter);
  const filtered = applyOrderSearch(all, filter.q);

  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = SELLER_PAGE_SIZE;
  const start = (page - 1) * pageSize;
  return {
    rows: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    windowed: all.length >= SELLER_ORDER_WINDOW
  };
}

// One order's detail, scoped to the seller: null unless the order contains at
// least one of this seller's items. Shows only this seller's lines.
export async function getSellerOrderDetail(sellerId: string, orderId: string): Promise<SellerOrderDetail | null> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("order_items")
    .select(`
      id, qty, unit_price, line_total, name, variant_attributes, fulfilment_status,
      order:orders!inner(id, order_no, status, placed_at, delivered_at, estimated_delivery_at, address_snapshot, payment_method, payment_status)
    `)
    .eq("seller_id", sellerId)
    .eq("order_id", orderId);
  if (error) throw error;

  type Row = {
    id: string;
    qty: number;
    unit_price: number;
    line_total: number;
    name: string;
    variant_attributes: Record<string, string> | null;
    fulfilment_status: string;
    order: {
      id: string;
      order_no: string;
      status: SellerOrderStatus;
      placed_at: string;
      delivered_at: string | null;
      estimated_delivery_at: string | null;
      address_snapshot: { city: string };
      payment_method: string;
      payment_status: string;
    };
  };
  const rows = (data ?? []) as unknown as Row[];
  if (rows.length === 0) return null;

  const order = rows[0].order;
  // This seller's parcel: its own status and delivery date (067), and who
  // cancelled it, if it was cancelled on its own (117).
  const [parcel, cancels] = await Promise.all([getConsignment(orderId, sellerId), parcelCancellations(orderId)]);
  const cancel = cancels.get(sellerId);
  const items: SellerOrderItemLine[] = rows.map(r => ({
    id: r.id,
    product_name: r.name,
    qty: r.qty,
    unit_price: r.unit_price,
    line_total: r.line_total,
    variant_attributes: r.variant_attributes ?? null
  }));

  const { data: returns } = await sb
    .from("returns")
    .select("status")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  const ret = (returns ?? []) as Array<{ status: string }>;
  // Prefer the first non-rejected status if several exist.
  const rstatus = ret.find(r => r.status !== "rejected")?.status ?? ret[0]?.status;
  const return_status: SellerReturnStatus =
    rstatus && ["requested", "approved", "received", "refunded", "rejected"].includes(rstatus)
      ? (rstatus as SellerReturnStatus)
      : "none";

  return {
    order_id: order.id,
    order_no: order.order_no,
    status: effectiveStatus(order.status, parcel?.status ?? rows[0].fulfilment_status),
    buyer_city: order.address_snapshot?.city ?? "—",
    placed_at: order.placed_at,
    delivered_at: parcel?.delivered_at ?? order.delivered_at,
    estimated_delivery_at: order.estimated_delivery_at,
    items,
    total_for_seller: items.reduce((s, i) => s + i.line_total, 0),
    return_status,
    paid_online: order.payment_method === "razorpay" && order.payment_status === "paid",
    cancelled_by: cancel?.cancelled_by ?? null,
    cancel_reason: cancel?.cancel_reason ?? null
  };
}

// A seller moves only their own parcel (067); the order's status follows in
// the database once every seller's parcel has moved.
export async function transitionOrderStatus(
  sellerId: string,
  orderId: string,
  next: SellerOrderItem["status"]
): Promise<{ ok: boolean; reason?: string }> {
  return transitionConsignment(sellerId, orderId, next as FulfilmentStatus);
}

// ----------- Returns -----------------------------------------------------

// Returns raised by buyers on orders containing this seller's items. `returns`
// has no seller_id, so scoping reuses groupedSellerOrders — which already
// resolves "orders that are mine" and carries each order's return_status. That
// inherits the same scan window as the Orders page.
export async function listSellerReturns(sellerId: string): Promise<SellerReturn[]> {
  const orders = await groupedSellerOrders(sellerId);
  const withReturns = orders.filter(o => o.return_status !== "none");
  if (withReturns.length === 0) return [];

  const byOrderId = new Map(withReturns.map(o => [o.order_id, o]));
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("returns")
    .select("id, order_id, status, reason, refund_amount, created_at, decided_at")
    .in("order_id", Array.from(byOrderId.keys()))
    .order("created_at", { ascending: false });
  if (error) throw error;

  type Row = {
    id: string;
    order_id: string;
    status: Exclude<SellerReturnStatus, "none">;
    reason: string;
    refund_amount: number | null;
    created_at: string;
    decided_at: string | null;
  };

  return ((data ?? []) as Row[]).flatMap(r => {
    const order = byOrderId.get(r.order_id);
    if (!order) return [];
    return [{
      id: r.id,
      order_id: r.order_id,
      order_no: order.order_no,
      status: r.status,
      reason: r.reason,
      refund_amount: r.refund_amount,
      created_at: r.created_at,
      decided_at: r.decided_at,
      items: order.items,
      total_for_seller: order.total_for_seller
    }];
  });
}

// ----------- Inventory ---------------------------------------------------

// Stock-status view of the seller's catalogue, filtered/sorted for the Inventory
// page. Tab counts (all/low/out) are computed over the category+search scope so
// switching stock tabs doesn't change them, while category/search does. The
// whole catalogue is fetched (inventory isn't paged); fine for a seller's set.
export async function listSellerInventory(
  sellerId: string,
  filter: SellerInventoryFilter = {}
): Promise<SellerInventoryView> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("id, name, slug, sku, stock, price, approval_status, visible, category:categories(name)")
    .eq("seller_id", sellerId);
  if (error) throw error;

  const all = ((data ?? []) as unknown as Array<SellerInventoryRow & { category: { name: string } | null }>).map(p => ({
    ...p,
    category: p.category?.name ?? ""
  }));

  const categories = Array.from(new Set(all.map(p => p.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));

  // Base scope: category + search. Both count sets are computed within it.
  const q = filter.q?.trim().toLowerCase();
  const base = all.filter(p => {
    if (filter.category && p.category !== filter.category) return false;
    if (q && !(p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q))) return false;
    return true;
  });

  // Listing-status counts (primary tab row) — independent of the stock/listing tab.
  const listingCounts = {
    all: base.length,
    active: base.filter(p => listingStatusOf(p) === "active").length,
    pending: base.filter(p => listingStatusOf(p) === "pending").length,
    rejected: base.filter(p => listingStatusOf(p) === "rejected").length,
    hidden: base.filter(p => listingStatusOf(p) === "hidden").length
  };

  // The stock tabs nest inside the selected listing status.
  const listing = filter.listing ?? "all";
  const scoped = listing === "all" ? base : base.filter(p => listingStatusOf(p) === listing);

  const isOut = (p: SellerInventoryRow) => p.stock === 0;
  const isLow = (p: SellerInventoryRow) => p.stock > 0 && p.stock < LOW_STOCK_THRESHOLD;
  const counts = {
    all: scoped.length,
    low: scoped.filter(isLow).length,
    out: scoped.filter(isOut).length
  };

  const stock = filter.stock ?? "all";
  const filtered = scoped.filter(p => (stock === "low" ? isLow(p) : stock === "out" ? isOut(p) : true));

  const sort = filter.sort ?? "stock_asc";
  const byName = (a: SellerInventoryRow, b: SellerInventoryRow) => a.name.localeCompare(b.name);
  const rows = [...filtered].sort((a, b) => {
    switch (sort) {
      case "stock_desc":
        return b.stock - a.stock || byName(a, b);
      case "name":
        return byName(a, b);
      case "price_desc":
        return b.price - a.price || byName(a, b);
      case "stock_asc":
      default:
        return a.stock - b.stock || byName(a, b);
    }
  });

  return { rows, counts, listingCounts, categories };
}

// Stock-only write. Unlike resubmitSellerProduct — which resets approval_status
// to 'pending' and hides the listing because it changes reviewable content —
// restocking is not a content change, so an approved product stays approved and
// live. Checkout still re-derives stock in Postgres (place_order), so this is a
// convenience write, never the purchasability decision.
export async function updateSellerStock(
  sellerId: string,
  productId: string,
  stock: unknown
): Promise<{ ok: true; stock: number } | { ok: false; reason: string }> {
  // Same rule as validateProductDraft's stock field: whole number, zero or more.
  if (typeof stock !== "number" || !Number.isInteger(stock) || stock < 0) {
    return { ok: false, reason: "invalid_stock" };
  }
  const sb = await supabaseServer();
  // Ownership is re-checked server-side rather than trusted from the client.
  const { data: product } = await sb
    .from("products")
    .select("id")
    .eq("id", productId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (!product) return { ok: false, reason: "not_found" };

  const { error } = await sb
    .from("products")
    .update({ stock })
    .eq("id", productId)
    .eq("seller_id", sellerId);
  if (error) return { ok: false, reason: error.message };
  return { ok: true, stock };
}

// Package-only write, for the same reason as the stock one: the box size and
// weight are shipping data, not reviewable content, so adding them to a live
// listing must not send it back to review and off the store. This is how the
// listings that predate the package requirement get theirs.
export async function updateSellerPackage(
  sellerId: string,
  productId: string,
  draft: Partial<PackageDraft>
): Promise<{ ok: true } | { ok: false; reason: string; errors?: Record<string, string> }> {
  const errors = packageErrors(draft);
  if (Object.keys(errors).length > 0) return { ok: false, reason: "invalid", errors };

  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("id")
    .eq("id", productId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (!product) return { ok: false, reason: "not_found" };

  const { error } = await sb
    .from("products")
    .update({
      package_size: draft.package_size,
      package_length_cm: draft.package_length_cm,
      package_width_cm: draft.package_width_cm,
      package_height_cm: draft.package_height_cm,
      package_weight_kg: draft.package_weight_kg
    })
    .eq("id", productId)
    .eq("seller_id", sellerId);
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

/** A seller's listings (live or awaiting review) still missing a package size, for the quick-fix page. */
export async function listProductsMissingPackage(
  sellerId: string
): Promise<Array<{ id: string; name: string; image: string | null; approval_status: string; visible: boolean; category: string }>> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("id, name, images, approval_status, visible, category:categories(name)")
    .eq("seller_id", sellerId)
    .neq("approval_status", "rejected")
    .or(PACKAGE_MISSING_FILTER)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return ((data ?? []) as unknown as Array<{
    id: string;
    name: string;
    images: string[] | null;
    approval_status: string;
    visible: boolean;
    category: { name: string } | null;
  }>).map(p => ({
    id: p.id,
    name: p.name,
    image: p.images?.[0] ?? null,
    approval_status: p.approval_status,
    visible: p.visible,
    category: p.category?.name ?? ""
  }));
}

// ----------- B2B pricing tiers -------------------------------------------

// The seller's B2B-available, approved products with their active tier ladders,
// for the Pricing page.
export async function listSellerB2BPricing(sellerId: string): Promise<SellerB2BProduct[]> {
  const sb = await supabaseServer();
  const { data: prods, error } = await sb
    .from("products")
    .select("id, name, slug, price, b2b_moq")
    .eq("seller_id", sellerId)
    .eq("b2b_available", true)
    .eq("approval_status", "approved")
    .order("name", { ascending: true });
  if (error) throw error;

  const products = (prods ?? []) as Array<{
    id: string;
    name: string;
    slug: string;
    price: number;
    b2b_moq: number | null;
  }>;
  if (products.length === 0) return [];

  const { data: tiersData } = await sb
    .from("b2b_price_tiers")
    .select("id, product_id, label, min_qty, max_qty, unit_price")
    .in("product_id", products.map(p => p.id))
    .eq("active", true);

  const byProduct = new Map<string, Array<PriceTier & { id: string }>>();
  for (const row of (tiersData ?? []) as Array<PriceTier & { product_id: string }>) {
    const list = byProduct.get(row.product_id) ?? [];
    list.push({ id: row.id, label: row.label, min_qty: row.min_qty, max_qty: row.max_qty, unit_price: row.unit_price });
    byProduct.set(row.product_id, sortTiers(list) as Array<PriceTier & { id: string }>);
  }

  return products.map(p => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    retail_price: p.price,
    moq: p.b2b_moq ?? 1,
    tiers: byProduct.get(p.id) ?? []
  }));
}

// Replace a product's entire active tier ladder in one call. Validates the whole
// set first (see validateTierLadder), then deletes and re-inserts. Not wrapped
// in a transaction (no RPC): a mid-write failure leaves the product with no
// tiers, which safely blocks B2B checkout (no_matching_tier) until re-saved,
// rather than corrupting prices. Scoped to the seller's own B2B products.
export async function replaceSellerProductTiers(
  sellerId: string,
  productId: string,
  tiers: unknown
): Promise<{ ok: true } | { ok: false; reason: string; errors?: string[] }> {
  const input = Array.isArray(tiers) ? tiers : [];
  const check = validateTierLadder(input);
  if (!check.ok) return { ok: false, reason: "invalid", errors: check.errors };

  // Ownership guard on the RLS-respecting user client: the seller can only see
  // their own product here.
  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("id, b2b_available")
    .eq("id", productId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (!product) return { ok: false, reason: "not_found" };
  if (!product.b2b_available) return { ok: false, reason: "not_b2b" };

  // The tier rewrite is a privileged write (b2b_price_tiers RLS does not grant
  // sellers insert), so run it on the service-role client — but only now that
  // ownership + b2b eligibility are confirmed. Not transactional: validated
  // above so the insert can't fail on our rules; a mid-write DB failure leaves
  // the product with no tiers (blocks B2B checkout) rather than bad prices.
  const admin = supabaseAdmin();
  const { error: delErr } = await admin.from("b2b_price_tiers").delete().eq("product_id", productId);
  if (delErr) return { ok: false, reason: delErr.message };

  if (check.value.length > 0) {
    const { error: insErr } = await admin.from("b2b_price_tiers").insert(
      check.value.map(t => ({
        product_id: productId,
        label: t.label,
        min_qty: t.min_qty,
        max_qty: t.max_qty,
        unit_price: t.unit_price,
        active: true
      }))
    );
    if (insErr) return { ok: false, reason: insErr.message };
  }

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
    .order("placed_at", { referencedTable: "orders", ascending: false });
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

// ----------- Growth report (Reports page) --------------------------------

function pctChange(curr: number, prev: number): number | null {
  if (prev === 0) return null; // no baseline to compare against — UI shows "New"
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

// Revenue/orders/units/AOV for the requested [from, to] window vs the
// equal-length window immediately before it, a daily revenue series across
// the window, top products by revenue, and an order-status breakdown — the
// data behind the seller Reports page. One query over the combined
// (previous + current) window, split and reduced in JS, matching the
// pragmatic style of getEarnings/getDashboardSummary rather than a new RPC.
export async function getSellerGrowthReport(
  sellerId: string,
  fromIso: string,
  toIso: string
): Promise<SellerGrowthReport> {
  const sb = await supabaseServer();
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const spanMs = Math.max(to.getTime() - from.getTime(), 0);
  const prevFrom = new Date(from.getTime() - spanMs);

  const { data, error } = await sb
    .from("order_items")
    .select("qty, line_total, net_to_seller, name, fulfilment_status, order:orders!inner(id, placed_at, status)")
    .eq("seller_id", sellerId)
    .gte("orders.placed_at", prevFrom.toISOString())
    .lte("orders.placed_at", toIso);
  if (error) throw error;

  type Row = {
    qty: number;
    line_total: number;
    net_to_seller: number | null;
    name: string;
    fulfilment_status: string;
    order: { id: string; placed_at: string; status: SellerOrderStatus } | { id: string; placed_at: string; status: SellerOrderStatus }[];
  };
  const rows = ((data ?? []) as unknown as Row[]).map(r => ({
    ...r,
    order: Array.isArray(r.order) ? r.order[0] : r.order
  }));

  const current = rows.filter(r => new Date(r.order.placed_at) >= from && new Date(r.order.placed_at) <= to);
  const previous = rows.filter(r => new Date(r.order.placed_at) >= prevFrom && new Date(r.order.placed_at) < from);

  const totals = (set: typeof rows) => {
    const orderIds = new Set(set.map(r => r.order.id));
    const revenue = set.reduce((s, r) => s + (r.net_to_seller ?? 0), 0);
    const gross = set.reduce((s, r) => s + r.line_total, 0);
    const units = set.reduce((s, r) => s + r.qty, 0);
    const orders = orderIds.size;
    return { revenue, gross, units, orders, aov: orders > 0 ? Math.round(gross / orders) : 0 };
  };
  // Sales figures leave cancelled parcels out; the status breakdown below
  // still lists them.
  const live = (set: typeof rows) => set.filter(r => r.fulfilment_status !== "cancelled");
  const cur = totals(live(current));
  const prev = totals(live(previous));
  const kpi = (a: number, b: number) => ({ current: a, previous: b, change_pct: pctChange(a, b) });

  // Daily revenue/orders series across the current window (one point per
  // calendar day, zero-filled where there were no sales that day).
  // India-time calendar days, not UTC.
  const dayKey = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
  const byDay = new Map<string, { revenue: number; orders: Set<string> }>();
  for (const r of live(current)) {
    const k = dayKey(r.order.placed_at);
    const agg = byDay.get(k) ?? { revenue: 0, orders: new Set<string>() };
    agg.revenue += r.net_to_seller ?? 0;
    agg.orders.add(r.order.id);
    byDay.set(k, agg);
  }
  const series: SellerGrowthPoint[] = [];
  const dayMs = 86400 * 1000;
  const spanDays = Math.min(Math.ceil(spanMs / dayMs) + 1, 366); // hard cap — defends against a bogus huge range
  for (let i = 0; i < spanDays; i++) {
    const k = dayKey(new Date(from.getTime() + i * dayMs).toISOString());
    const agg = byDay.get(k);
    series.push({ date: k, revenue: agg?.revenue ?? 0, orders: agg?.orders.size ?? 0 });
  }

  // Top products by revenue, current window — grouped by the order_item name
  // snapshot (stable even if the product is edited/deleted later).
  const byProduct = new Map<string, { qty: number; revenue: number }>();
  for (const r of current) {
    const agg = byProduct.get(r.name) ?? { qty: 0, revenue: 0 };
    agg.qty += r.qty;
    agg.revenue += r.line_total;
    byProduct.set(r.name, agg);
  }
  const top_products = [...byProduct.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  // Status breakdown of this seller's parcels, current window — one per order,
  // so a multi-line order isn't counted twice.
  const statusByOrder = new Map<string, SellerOrderStatus>();
  for (const r of current) statusByOrder.set(r.order.id, effectiveStatus(r.order.status, r.fulfilment_status));
  const statusCounts = new Map<SellerOrderStatus, number>();
  for (const s of statusByOrder.values()) statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1);
  const status_breakdown = [...statusCounts.entries()].map(([status, count]) => ({ status, count }));

  return {
    from: fromIso,
    to: toIso,
    kpis: {
      revenue: kpi(cur.revenue, prev.revenue),
      orders: kpi(cur.orders, prev.orders),
      units: kpi(cur.units, prev.units),
      aov: kpi(cur.aov, prev.aov)
    },
    series,
    top_products,
    status_breakdown
  };
}

// ----------- Account & bank ---------------------------------------------

export type SellerBankAccount = {
  id: string;
  beneficiary_name: string;
  account_number: string;
  ifsc: string;
  bank_name: string;
  branch: string | null;
};

export type SellerAccountSummary = {
  business_name: string;
  commission_pct: number;
  status: string;
  email: string | null;
  contact_phone: string | null;
  gst_number: string | null;
  pan_number: string | null;
  bank_account: SellerBankAccount | null;
};

export async function getSellerAccount(userId: string): Promise<SellerAccountSummary> {
  const sb = await supabaseServer();

  // `sellers.user_id` has no declared FK to `user_profiles.user_id`, so
  // PostgREST cannot embed one in the other: asking for
  // `profile:user_profiles!inner(status)` fails with PGRST200 and returns NO
  // ROW AT ALL. That silently emptied this whole page — including the saved
  // bank account, which made sellers re-submit and left 149 orphaned
  // bank_accounts rows behind. Two queries instead, the same way
  // listAdminSellers() already does it.
  const [{ data: sellerRow, error: sellerErr }, { data: profileRow }] = await Promise.all([
    sb
      .from("sellers")
      .select(
        "user_id, business_name, commission_pct, default_payout_account_id, contact_phone, gst_number, pan_number"
      )
      .eq("user_id", userId)
      .maybeSingle(),
    sb.from("user_profiles").select("status").eq("user_id", userId).maybeSingle()
  ]);
  // Don't fail silently a second time: an error here means the seller sees an
  // empty account page, which is indistinguishable from "nothing saved".
  if (sellerErr) throw sellerErr;

  const { data: app } = await sb
    .from("seller_applications")
    .select("contact_phone, gst_number, pan_number")
    .eq("user_id", userId)
    .eq("status", "approved")
    .order("reviewed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Live, admin-verified identity (migration 061), falling back to the approved
  // application for sellers who have never changed anything since applying.
  const identity = liveIdentity(sellerRow, app);

  const { data: authUser } = await sb.auth.getUser();

  let bank_account: SellerBankAccount | null = null;
  const bankId = (sellerRow as { default_payout_account_id?: string | null } | null)?.default_payout_account_id ?? null;
  if (bankId) {
    const { data: bank } = await sb
      .from("bank_accounts")
      .select("id, beneficiary_name, account_number, ifsc, bank_name, branch")
      .eq("id", bankId)
      .maybeSingle();
    bank_account = (bank ?? null) as SellerBankAccount | null;
  }

  const profile = (profileRow ?? null) as { status: string } | null;

  return {
    business_name: identity.business_name,
    commission_pct: (sellerRow as { commission_pct?: number } | null)?.commission_pct ?? 12,
    status: profile?.status ?? "active",
    email: authUser?.user?.email ?? null,
    contact_phone: identity.contact_phone,
    gst_number: identity.gst_number,
    pan_number: identity.pan_number,
    bank_account
  };
}

export async function upsertSellerBankAccount(
  userId: string,
  body: { beneficiary_name: string; account_number: string; ifsc: string; bank_name: string; branch?: string | null }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  // Confirm the requester is actually a seller record.
  const { data: seller } = await sb
    .from("sellers")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!seller) return { ok: false, reason: "not_a_seller" };

  const { data: bank, error: bErr } = await sb
    .from("bank_accounts")
    .insert({
      beneficiary_name: body.beneficiary_name,
      account_number: body.account_number,
      ifsc: body.ifsc,
      bank_name: body.bank_name,
      branch: body.branch ?? null,
      active: true
    })
    .select("id")
    .single();
  if (bErr || !bank) return { ok: false, reason: bErr?.message ?? "insert_failed" };

  const { error: uErr } = await sb
    .from("sellers")
    .update({ default_payout_account_id: bank.id })
    .eq("user_id", userId);
  if (uErr) return { ok: false, reason: uErr.message };

  return { ok: true };
}

// ----------- Seller application ------------------------------------------

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// PAN: AAAAA9999A. The 4th letter is the holder type — P individual,
// C company, F firm/LLP, H HUF, A AOP, T trust, B body of individuals,
// L local authority, J artificial juridical person, G government.
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export async function submitSellerApplication(
  userId: string,
  body: {
    business_name: string;
    contact_phone: string;
    alternate_phone?: string;
    contact_email: string;
    gst_number?: string;
    /** Required when there is no GSTIN (Notification 37/2023, migration 102). */
    gst_enrolment_id?: string;
    pan_number: string;
    pickup_address: Record<string, string>;
    reason?: string;
    referral_code?: string;
    agreement_accepted?: boolean;
    agreement_version?: string;
  }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // The admin's "sellers may sign up with email" switch (migration 100): off
  // means a new seller's account has to be a Google one.
  if (!(await isEmailSignupAllowed()) && !(await hasGoogleIdentity(userId))) {
    return { ok: false, reason: "google_account_required" };
  }

  // The seller agreement has to be accepted here, not just in the form — this
  // row is the record we would rely on if a seller ever disputes the terms.
  if (body.agreement_accepted !== true) return { ok: false, reason: "agreement_not_accepted" };
  // The form echoes back the revision it rendered. If it doesn't match what we
  // publish now, the applicant read a superseded text, so stamping the current
  // version would misrecord what they agreed to — send them back to re-read it.
  if (body.agreement_version !== SELLER_AGREEMENT_VERSION) {
    return { ok: false, reason: "agreement_outdated" };
  }

  if (!EMAIL_RE.test(body.contact_email.trim())) return { ok: false, reason: "invalid_email" };

  // Required since migration 090; booking refuses a seller without one.
  const alternate = checkAlternatePhone(body.alternate_phone, body.contact_phone);
  if (!alternate.ok) return { ok: false, reason: `alternate_phone_${alternate.code}` };

  // GSTIN was required of every new seller from migration 070; it is optional
  // since 2026-10-05 (the owner's decision), so small sellers without a GST
  // registration can apply. A GSTIN that IS given still goes through every
  // check below — format, its PAN, the OTP proof when the 087 switch asks for
  // it, and one account per GSTIN. PAN stays required: TDS (194-O) needs it.
  const gst = body.gst_number?.trim().toUpperCase() ?? "";
  if (gst && !GSTIN_RE.test(gst)) return { ok: false, reason: "invalid_gst" };

  const pan = body.pan_number?.trim().toUpperCase() ?? "";
  if (!PAN_RE.test(pan)) return { ok: false, reason: "invalid_pan" };
  // A GSTIN embeds its holder's PAN at characters 3-12, so the two must
  // describe the same entity. Catching the mismatch here beats discovering
  // it at payout time, when TDS is already filed against the wrong PAN.
  if (gst && gst.slice(2, 12) !== pan) return { ok: false, reason: "pan_gst_mismatch" };

  // No GSTIN: Notification 37/2023 lets a person sell goods through us without
  // registering only once the GST portal has given them an enrolment number,
  // which GSTR-8 Table 3.1 reports them by (migration 102). With a GSTIN it is
  // meaningless — registration supersedes it — so it is not stored.
  const enrolment = gst ? null : normalizeEnrolmentId(body.gst_enrolment_id);
  if (!gst) {
    if (!enrolment) return { ok: false, reason: "enrolment_required" };
    if (!isValidEnrolmentId(enrolment)) return { ok: false, reason: "invalid_enrolment_id" };
  }

  // The pickup pincode becomes sellers.pickup_pincode on approval, the origin
  // every courier quote for this seller is made from (migration 064). Its check
  // constraint rejects anything but a real PIN, so a bad one has to be caught
  // here, where the applicant can still fix it.
  const pickupPincode = String(body.pickup_address?.pincode ?? "").trim();
  if (!isValidPincode(pickupPincode)) return { ok: false, reason: "invalid_pincode" };

  // And a real PIN is not enough: Ekart has to be willing to send a rider
  // there. The form checks this as they type, but the form is not the
  // authority — anything can POST this route. Only a definite refusal blocks;
  // an unreachable lookup lets the application through, because a courier
  // outage is not a reason to turn away a seller (admin re-checks at approval).
  const pickup = await checkPickupServiceability(pickupPincode);
  if (!pickup.collectible && pickup.reason === "no_pickup") {
    return { ok: false, reason: "pickup_not_serviceable" };
  }

  // The state becomes sellers.pickup_state on approval, and for a seller with
  // no GSTIN it is the one state they may sell into (supply-scope.ts). So it
  // is the pincode's, never what was typed (lib/address-state.ts).
  const pickupState = await resolveAddressState(pickupPincode, body.pickup_address?.state);
  if (!pickupState.ok) return { ok: false, reason: "invalid_state" };

  // Everything above is a format check on what was sent. This one is not: a
  // typed GSTIN counts for nothing until this account has proved it through
  // GSTN's own OTP handshake, and the browser can send any 15 characters it
  // likes. It sits after the cheap checks because it costs a database read,
  // and an applicant with three other mistakes should hear about those first.
  //
  // Unless an admin has switched the proof off (migration 087) — the OTP needs
  // a GSP contract before it works in production. Then a GSTIN this account
  // did prove is still stamped, and an unproved one goes in with
  // gst_verified_at null for the admin to see at review.
  // No GSTIN given: nothing to prove, and the application goes in without one.
  const verification = gst ? await getGstVerification(userId) : null;
  const proved = !!gst && !!verification && verification.gstin === gst && isTrustworthyVerification(verification);
  if (gst && !proved) {
    if (await isGstVerificationRequired()) {
      if (!verification || verification.gstin !== gst) return { ok: false, reason: "gst_not_verified" };
      // A proof produced by the mock adapter must never open a real seller
      // account; outside development it is treated as no proof at all.
      return { ok: false, reason: "gst_verification_untrusted" };
    }
    // Without the proof, the one-account-per-GSTIN lock of 070 still has to
    // hold: nobody may apply with a GSTIN another account has proved, or one
    // an existing seller already trades under.
    if (await gstinHeldByAnother(userId, gst)) return { ok: false, reason: "gstin_taken" };
  }

  // And the GSTIN has to be a live registration (migration 101). The form
  // shows this as they type; this is the check that holds. Usually a cache hit
  // — the form's own lookup filled it moments ago.
  //
  // Only the register's own answer blocks. No key, gstinapi.in down, out of
  // credits, or this account over its daily allowance: the application goes
  // in unchecked, and the admin reviewing it sees "Not checked" and a button.
  // A seller is never turned away because our lookup service is.
  if (gst) {
    const register = await checkGstinRegister(gst, { userId });
    if (register.ok) {
      const verdict = gstRegisterVerdict(register.record);
      if (verdict === "not_found") return { ok: false, reason: "gst_not_registered" };
      if (verdict === "inactive") return { ok: false, reason: "gst_inactive" };
    } else if (register.reason === "invalid_gstin") {
      return { ok: false, reason: "invalid_gst" };
    }
  }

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

  // Validate the agent referral code up front (it's optional). Blocking here
  // gives the seller immediate feedback instead of the code silently failing
  // to attribute at admin-approval time. Reasons are prefixed `referral_` so
  // the form can point the error at that field.
  const referral = body.referral_code?.trim().toUpperCase();
  if (referral && referral.length > 0) {
    const check = await validateSellerReferralCode(userId, referral);
    if (!check.ok) return { ok: false, reason: `referral_${check.reason}` };
  }

  const { error } = await sb.from("seller_applications").insert({
    user_id: userId,
    business_name: body.business_name,
    contact_phone: body.contact_phone,
    alternate_phone: alternate.value,
    contact_email: body.contact_email.trim(),
    gst_number: gst || null,
    // Stamped from the proof, so an admin reviewing this months later can tell
    // a verified application from one that predates the rule.
    gst_verified_at: proved && verification ? verification.verified_at : null,
    gst_enrolment_id: enrolment,
    pan_number: pan,
    pickup_address: { ...body.pickup_address, pincode: pickupPincode, state: pickupState.state },
    reason: body.reason ?? null,
    referral_code: referral && referral.length > 0 ? referral : null,
    agreement_version: SELLER_AGREEMENT_VERSION,
    agreement_accepted_at: new Date().toISOString(),
    status: "pending"
  });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

async function gstinHeldByAnother(userId: string, gstin: string): Promise<boolean> {
  const sb = supabaseAdmin();
  const [{ data: proof }, { data: sellers }] = await Promise.all([
    sb.from("gst_verifications").select("user_id").eq("gstin", gstin).maybeSingle(),
    sb.from("sellers").select("user_id").eq("gst_number", gstin).neq("user_id", userId).limit(1)
  ]);
  if (proof && (proof as { user_id: string }).user_id !== userId) return true;
  return (sellers ?? []).length > 0;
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

/**
 * The seller's own collection point, for the account page's pickup card.
 *
 * Kept out of getSellerAccount so that page's existing shape is untouched;
 * `registered` reports whether Ekart currently holds this address (migration
 * 068), which is cleared whenever the address moves.
 */
export async function getSellerPickup(userId: string): Promise<{
  line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  registered: boolean;
}> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("sellers")
    .select("pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias")
    .eq("user_id", userId)
    .maybeSingle();
  // An error here would render as "no pickup address", which a seller would
  // "fix" by overwriting a perfectly good one.
  if (error) throw error;
  const s = data as {
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    pickup_pincode: string | null;
    ekart_pickup_alias: string | null;
  } | null;
  return {
    line1: s?.pickup_line1 ?? null,
    city: s?.pickup_city ?? null,
    state: s?.pickup_state ?? null,
    pincode: s?.pickup_pincode ?? null,
    registered: Boolean(s?.ekart_pickup_alias)
  };
}
