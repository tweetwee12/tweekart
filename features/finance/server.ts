import "server-only";
import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { estimatePackageDelivery } from "@/features/shipping/estimate";
import { FLAT_DELIVERY_FEE } from "@/lib/pricing";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";

/**
 * The seller financial system (migration 083). Every number comes from
 * Postgres — finance_breakdown() is the one calculation, used by the product
 * form's earnings calculator and by every order's settlement snapshot. This
 * module only fetches, and never computes money itself.
 *
 *   pending   parcel not delivered yet
 *   on hold   delivered, still inside the return window
 *   balance   posted to the ledger: what Tweekart owes the seller
 *   reserved  in a payout that is not paid yet
 *   available balance − reserved: what the next payout can take
 */

export type Breakdown = {
  gross: number;
  taxable: number;
  product_gst: number;
  commission: number;
  platform_fee: number;
  gst_on_fees: number;
  shipping: number;
  tcs: number;
  tds: number;
  tds_pct: number;
  settlement: number;
};

export type FinanceRules = {
  product_gst_pct: number;
  commission_basis: "exclusive" | "inclusive";
  fee_gst_pct: number;
  tds_pct: number;
  tds_no_pan_pct: number;
  tcs_pct: number;
  fees: Array<{ id: string; label: string; category_id: string | null; basis: "per_item" | "per_parcel"; amount: number }>;
};

export type Estimate = Breakdown & {
  /** The GST rate this listing will be sold at (migration 103). */
  gst_pct: number;
  /** Why: unregistered | composition | slab | hsn_code | hsn_parent | hsn_chapter | default (rate not set). */
  gst_source: string;
  commission_pct: number;
  has_pan: boolean;
  /** No TDS: an individual/HUF seller whose sales this financial year stay within the threshold (115). */
  tds_exempt: boolean;
  rules: FinanceRules;
  shipping_note: string;
  /** What the buyer pays for delivery, when the seller does not — for information. */
  buyer_delivery: { from: number; to: number } | null;
};

export type Wallet = {
  balance: number;
  reserved: number;
  available: number;
  pending: number;
  on_hold: number;
  paid: number;
  adjustments: number;
};

export type SellerParcel = Breakdown & {
  /** No TDS under the small-seller exemption (115). */
  tds_exempt: boolean;
  /** Taxable value whose skipped TDS this settlement caught up (115). */
  tds_catch_up_base: number;
  order_id: string;
  order_no: string;
  placed_at: string;
  parcel_status: string;
  state: "pending" | "on_hold" | "settled" | "cancelled";
  posted_at: string | null;
  release_at: string | null;
  commission_basis: string;
  lines: Array<{ name: string; qty: number; gross: number; commission_pct: number; commission: number }>;
};

export type StatementEntry = { id: string; kind: string; memo: string; created_at: string; amount: number; order_no: string | null; utr: string | null };

const num = (v: unknown) => Number(v ?? 0);

function toBreakdown(r: Record<string, unknown>): Breakdown {
  return {
    gross: num(r.gross),
    taxable: num(r.taxable),
    product_gst: num(r.product_gst),
    commission: num(r.commission),
    platform_fee: num(r.platform_fee),
    gst_on_fees: num(r.gst_on_fees),
    shipping: num(r.shipping),
    tcs: num(r.tcs),
    tds: num(r.tds),
    tds_pct: num(r.tds_pct),
    settlement: num(r.settlement)
  };
}

/**
 * The earnings calculator. The seller pays delivery (084: every listing is
 * free delivery for the buyer), so the estimate deducts the courier rate for
 * the package — the far-city rate, so it never flatters — from the size the
 * seller has typed, or the saved listing's. With no size yet it deducts the
 * flat fee checkout would charge the seller.
 */
export type PackageDims = { weightKg: number; lengthCm: number; widthCm: number; heightCm: number };

export async function estimateEarnings(
  sellerId: string,
  input: {
    price: number;
    categorySlug: string | null;
    productId: string | null;
    pkg: PackageDims | null;
    /** The HSN code as typed in the form; else the saved listing's. Decides the GST rate (103). */
    hsn?: string | null;
  }
): Promise<Estimate> {
  const sb = supabaseAdmin();
  let categoryId: string | null = null;
  if (input.categorySlug) {
    const { data } = await sb.from("categories").select("id").eq("slug", input.categorySlug).maybeSingle();
    categoryId = (data as { id: string } | null)?.id ?? null;
  }

  let hsn = input.hsn?.trim() || null;
  const { data: settingsRow } = await sb.from("finance_settings").select("seller_pays_delivery").eq("id", 1).maybeSingle();
  let sellerPays = (settingsRow as { seller_pays_delivery: boolean } | null)?.seller_pays_delivery ?? true;
  let dims = input.pkg;
  if (input.productId) {
    const { data: p } = await sb
      .from("products")
      .select("free_delivery, package_weight_kg, package_length_cm, package_width_cm, package_height_cm, seller_id, hsn_code")
      .eq("id", input.productId)
      .maybeSingle();
    const prod = p as {
      free_delivery: boolean;
      package_weight_kg: number | null;
      package_length_cm: number | null;
      package_width_cm: number | null;
      package_height_cm: number | null;
      seller_id: string;
      hsn_code: string | null;
    } | null;
    if (prod && prod.seller_id === sellerId) {
      sellerPays = prod.free_delivery;
      if (!hsn) hsn = prod.hsn_code;
      if (!dims && prod.package_weight_kg && prod.package_length_cm && prod.package_width_cm && prod.package_height_cm) {
        dims = {
          weightKg: Number(prod.package_weight_kg),
          lengthCm: Number(prod.package_length_cm),
          widthCm: Number(prod.package_width_cm),
          heightCm: Number(prod.package_height_cm)
        };
      }
    }
  }

  let rates: { from: number; to: number } | null = null;
  if (dims) {
    const { data: s } = await sb.from("sellers").select("pickup_pincode").eq("user_id", sellerId).maybeSingle();
    const est = await estimatePackageDelivery({
      ...dims,
      price: input.price,
      pickupPincode: (s as { pickup_pincode: string | null } | null)?.pickup_pincode ?? null
    });
    if (est.ok) {
      const fees = est.rows.map(r => r.online ?? est.flat_fee);
      rates = { from: Math.min(...fees), to: Math.max(...fees) };
    }
  }

  let shipping = 0;
  let shippingNote: string;
  let buyerDelivery: Estimate["buyer_delivery"] = null;
  if (sellerPays) {
    shipping = rates ? rates.to : FLAT_DELIVERY_FEE;
    shippingNote = rates
      ? `You pay delivery; the buyer sees free delivery. It costs ₹${rates.from}–₹${rates.to} depending on distance — the far-city rate is shown.`
      : `You pay delivery; the buyer sees free delivery. Add the package size for the real rate — ₹${FLAT_DELIVERY_FEE} is used until then.`;
  } else {
    buyerDelivery = rates;
    shippingNote = "The buyer pays delivery at checkout, so nothing is deducted for it.";
  }

  const args = { p_seller_id: sellerId, p_price: input.price, p_category_id: categoryId, p_shipping: shipping };
  // At the rate this listing will carry (migration 103: seller status, price
  // slab, HSN). A database without 103 has no p_hsn — then the old call.
  let { data, error } = await sb.rpc("finance_estimate", { ...args, p_hsn: hsn });
  if (error && /p_hsn|function .*finance_estimate/i.test(error.message)) {
    ({ data, error } = await sb.rpc("finance_estimate", args));
  }
  if (error) throw new Error(`finance_estimate failed: ${error.message}`);
  const r = data as Record<string, unknown> & { rules: FinanceRules; commission_pct: number; gst_pct?: number | string | null; gst_source?: string | null };
  const rules = r.rules;
  const breakdown = toBreakdown(r);
  return {
    ...breakdown,
    gst_pct: r.gst_pct === undefined || r.gst_pct === null ? Number(rules.product_gst_pct) : Number(r.gst_pct),
    gst_source: r.gst_source ?? "default",
    commission_pct: num(r.commission_pct),
    has_pan: breakdown.tds_pct === Number(rules.tds_pct),
    tds_exempt: (r as { tds_exempt?: unknown }).tds_exempt === true,
    rules,
    shipping_note: shippingNote,
    buyer_delivery: buyerDelivery
  };
}

export async function getWallet(sellerId: string): Promise<Wallet> {
  const { data, error } = await supabaseAdmin().rpc("seller_wallet", { p_seller_id: sellerId });
  if (error) throw new Error(`seller_wallet failed: ${error.message}`);
  const w = data as Record<string, unknown>;
  return {
    balance: num(w.balance),
    reserved: num(w.reserved),
    available: num(w.available),
    pending: num(w.pending),
    on_hold: num(w.on_hold),
    paid: num(w.paid),
    adjustments: num(w.adjustments)
  };
}

/** Orders' return windows in days: the longest returnable/replacement listing, never under 7 (as order_return_window_days). */
async function orderReturnWindows(orderIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (orderIds.length === 0) return out;
  const sb = supabaseAdmin();
  const { data: lines } = await sb.from("order_items").select("order_id, product_id").in("order_id", orderIds);
  const productIds = [...new Set(((lines ?? []) as Array<{ product_id: string | null }>).map(l => l.product_id).filter((x): x is string => !!x))];
  const { data: products } = productIds.length
    ? await sb.from("products").select("id, return_policy, return_window_days").in("id", productIds)
    : { data: [] as Array<{ id: string; return_policy: string | null; return_window_days: number | null }> };
  const win = new Map(
    ((products ?? []) as Array<{ id: string; return_policy: string | null; return_window_days: number | null }>).map(p => [
      p.id,
      p.return_policy === "non_returnable" ? 7 : Number(p.return_window_days ?? 7)
    ])
  );
  for (const l of (lines ?? []) as Array<{ order_id: string; product_id: string | null }>) {
    const w = l.product_id ? win.get(l.product_id) ?? 7 : 7;
    out.set(l.order_id, Math.max(out.get(l.order_id) ?? 7, w));
  }
  return out;
}

/** Every parcel of this seller's, newest first, with its frozen breakdown. */
export async function listSellerParcels(sellerId: string, limit = 100): Promise<SellerParcel[]> {
  const sb = supabaseAdmin();
  const [{ data: snaps }, { data: settings }] = await Promise.all([
    sb
      .from("order_financial_snapshots")
      .select("*, orders!inner(order_no, placed_at, created_at, delivered_at)")
      .eq("seller_id", sellerId)
      .order("computed_at", { ascending: false })
      .limit(limit),
    sb.from("finance_settings").select("settlement_hold_days").eq("id", 1).single()
  ]);
  const rows = (snaps ?? []) as Array<Record<string, unknown> & { orders: { order_no: string; placed_at: string | null; created_at: string; delivered_at: string | null } }>;
  const orderIds = rows.map(r => r.order_id as string);
  const { data: cons } = orderIds.length
    ? await sb.from("order_consignments").select("order_id, status, delivered_at").eq("seller_id", sellerId).in("order_id", orderIds)
    : { data: [] };
  const byOrder = new Map(((cons ?? []) as Array<{ order_id: string; status: string; delivered_at: string | null }>).map(c => [c.order_id, c]));
  const hold = (settings as { settlement_hold_days: number } | null)?.settlement_hold_days ?? 7;
  // Each order's return window — order_return_window_days() (114): the money
  // is released after the later of the hold and this, not after the hold.
  const windowByOrder = await orderReturnWindows(orderIds);

  return rows
    .map(r => {
      const c = byOrder.get(r.order_id as string);
      const status = c?.status ?? "placed";
      const deliveredAt = c?.delivered_at ?? r.orders.delivered_at;
      const posted = r.posted_at as string | null;
      const state: SellerParcel["state"] = status === "cancelled" ? "cancelled" : posted ? "settled" : status === "delivered" ? "on_hold" : "pending";
      return {
        ...toBreakdown(r),
        order_id: r.order_id as string,
        order_no: r.orders.order_no,
        placed_at: r.orders.placed_at ?? r.orders.created_at,
        parcel_status: status,
        state,
        posted_at: posted,
        release_at:
          state === "on_hold" && deliveredAt
            ? new Date(Date.parse(deliveredAt) + Math.max(hold, windowByOrder.get(r.order_id as string) ?? 7) * 86_400_000).toISOString()
            : null,
        tds_exempt: r.tds_exempt === true,
        tds_catch_up_base: num(r.tds_catch_up_base),
        commission_basis: String((r.rules as { commission_basis?: string })?.commission_basis ?? "exclusive"),
        lines: ((r.lines as Array<Record<string, unknown>>) ?? []).map(l => ({
          name: String(l.name ?? ""),
          qty: num(l.qty),
          gross: num(l.gross),
          commission_pct: num(l.commission_pct),
          commission: num(l.commission)
        }))
      };
    })
    .sort((a, b) => (a.placed_at < b.placed_at ? 1 : -1));
}

/** The seller's ledger: every credit and debit to their balance, newest first. */
export async function listSellerStatement(sellerId: string, limit = 200): Promise<StatementEntry[]> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("ledger_entries")
    .select("id, debit, credit, ledger_transactions!inner(id, kind, memo, created_at, order_id, payout_id)")
    .eq("account", "seller_payable")
    .eq("seller_id", sellerId)
    .order("id", { ascending: false })
    .limit(limit);
  const rows = (data ?? []) as unknown as Array<{
    id: number;
    debit: number;
    credit: number;
    ledger_transactions: { id: string; kind: string; memo: string; created_at: string; order_id: string | null; payout_id: string | null };
  }>;
  const orderIds = [...new Set(rows.map(r => r.ledger_transactions.order_id).filter((x): x is string => !!x))];
  const payoutIds = [...new Set(rows.map(r => r.ledger_transactions.payout_id).filter((x): x is string => !!x))];
  const [{ data: orders }, { data: payouts }] = await Promise.all([
    orderIds.length ? sb.from("orders").select("id, order_no").in("id", orderIds) : Promise.resolve({ data: [] }),
    payoutIds.length ? sb.from("payouts").select("id, utr").in("id", payoutIds) : Promise.resolve({ data: [] })
  ]);
  const orderNo = new Map(((orders ?? []) as Array<{ id: string; order_no: string }>).map(o => [o.id, o.order_no]));
  const utr = new Map(((payouts ?? []) as Array<{ id: string; utr: string | null }>).map(p => [p.id, p.utr]));
  return rows.map(r => ({
    id: String(r.id),
    kind: r.ledger_transactions.kind,
    memo: r.ledger_transactions.memo,
    created_at: r.ledger_transactions.created_at,
    amount: num(r.credit) - num(r.debit),
    order_no: r.ledger_transactions.order_id ? orderNo.get(r.ledger_transactions.order_id) ?? null : null,
    utr: r.ledger_transactions.payout_id ? utr.get(r.ledger_transactions.payout_id) ?? null : null
  }));
}

export async function getSellerTaxFlags(sellerId: string): Promise<{ has_pan: boolean; has_bank: boolean; has_gstin: boolean }> {
  const { data } = await supabaseAdmin().from("sellers").select("pan_number, gst_number, default_payout_account_id").eq("user_id", sellerId).maybeSingle();
  const s = data as { pan_number: string | null; gst_number: string | null; default_payout_account_id: string | null } | null;
  return { has_pan: !!s?.pan_number?.trim(), has_gstin: !!s?.gst_number?.trim(), has_bank: !!s?.default_payout_account_id };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export type FinanceSettings = {
  product_gst_pct: number;
  commission_basis: "exclusive" | "inclusive";
  fee_gst_pct: number;
  tds_pct: number;
  tds_no_pan_pct: number;
  /** 115: an individual/HUF seller's yearly sales (excl. GST) free of TDS; 0 = no exemption. */
  tds_exempt_threshold: number;
  tcs_pct: number;
  settlement_hold_days: number;
  min_payout: number;
  /** 084: the seller pays delivery on every listing; the buyer pays none. */
  seller_pays_delivery: boolean;
  updated_at: string;
};

export type FeeRule = {
  id: string;
  label: string;
  category_id: string | null;
  basis: "per_item" | "per_parcel";
  amount: number;
  active: boolean;
  effective_from: string;
  effective_to: string | null;
};

export async function getFinanceSettings(): Promise<FinanceSettings> {
  const { data, error } = await supabaseAdmin().from("finance_settings").select("*").eq("id", 1).single();
  if (error) throw new Error(`finance_settings: ${error.message}`);
  const s = data as Record<string, unknown>;
  return {
    product_gst_pct: num(s.product_gst_pct),
    commission_basis: s.commission_basis as FinanceSettings["commission_basis"],
    fee_gst_pct: num(s.fee_gst_pct),
    tds_pct: num(s.tds_pct),
    tds_no_pan_pct: num(s.tds_no_pan_pct),
    // Absent before 115: the statutory ₹5 lakh.
    tds_exempt_threshold: s.tds_exempt_threshold === undefined ? 500000 : num(s.tds_exempt_threshold),
    tcs_pct: num(s.tcs_pct),
    settlement_hold_days: num(s.settlement_hold_days),
    min_payout: num(s.min_payout),
    seller_pays_delivery: s.seller_pays_delivery !== false,
    updated_at: String(s.updated_at)
  };
}

export async function listFeeRules(): Promise<FeeRule[]> {
  const { data } = await supabaseAdmin().from("platform_fee_rules").select("*").order("created_at", { ascending: false });
  return ((data ?? []) as Array<Record<string, unknown>>).map(r => ({
    id: String(r.id),
    label: String(r.label),
    category_id: (r.category_id as string | null) ?? null,
    basis: r.basis as FeeRule["basis"],
    amount: num(r.amount),
    active: !!r.active,
    effective_from: String(r.effective_from),
    effective_to: (r.effective_to as string | null) ?? null
  }));
}

export type FinanceOverview = {
  gmv: number;
  commission: number;
  platform_fee: number;
  gst_on_fees: number;
  tcs: number;
  tds: number;
  shipping: number;
  settlement: number;
  parcels: number;
  pending: number;
  on_hold: number;
  refunds: number;
  seller_liability: number;
  payouts_open: number;
  payouts_paid: number;
  trial_balance: { debits: number; credits: number };
  accounts: Array<{ code: string; name: string; kind: string; balance: number }>;
};

export async function getFinanceOverview(days: number): Promise<FinanceOverview> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabaseAdmin().rpc("admin_finance_overview", { p_since: since });
  if (error) throw new Error(`admin_finance_overview failed: ${error.message}`);
  const o = data as Record<string, unknown> & { trial_balance: Record<string, unknown>; accounts: Array<Record<string, unknown>> };
  const n = (k: string) => num(o[k]);
  return {
    gmv: n("gmv"),
    commission: n("commission"),
    platform_fee: n("platform_fee"),
    gst_on_fees: n("gst_on_fees"),
    tcs: n("tcs"),
    tds: n("tds"),
    shipping: n("shipping"),
    settlement: n("settlement"),
    parcels: n("parcels"),
    pending: n("pending"),
    on_hold: n("on_hold"),
    refunds: n("refunds"),
    seller_liability: n("seller_liability"),
    payouts_open: n("payouts_open"),
    payouts_paid: n("payouts_paid"),
    trial_balance: { debits: num(o.trial_balance?.debits), credits: num(o.trial_balance?.credits) },
    accounts: (o.accounts ?? []).map(a => ({ code: String(a.code), name: String(a.name), kind: String(a.kind), balance: num(a.balance) }))
  };
}

export type TaxRow = {
  month: string;
  seller_id: string;
  business_name: string | null;
  pan_number: string | null;
  gst_number: string | null;
  parcels: number;
  gross: number;
  taxable: number;
  tcs: number;
  tds: number;
  commission: number;
  gst_on_fees: number;
  /** Taxable value posted with no TDS under the small-seller exemption (115) — for the TDS return. */
  tds_exempt_taxable: number;
};

/**
 * TDS (194-O) and TCS (section 52) per seller per month, for Form 26Q and to
 * check the TCS ledger: from settlements POSTED to the seller ledger, by the
 * India-time month they posted. That is when both are actually deducted —
 * finance_post_eligible() credits tds_payable and tcs_payable as it credits
 * the seller. (It used to sum every parcel by the month it was ORDERED,
 * delivered or not, and parcels that were returned — counting TDS that was
 * never deducted, in the wrong month.) GSTR-8 itself counts supplies by
 * delivery month: use Admin → GST for that return.
 *
 * Sums posted snapshots here rather than in SQL: a read-only report, so no
 * migration is needed to correct it.
 */
export async function getTaxReport(days: number): Promise<TaxRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sb = supabaseAdmin();
  type Snap = {
    seller_id: string;
    gross: number | string;
    taxable: number | string;
    tcs: number | string;
    tds: number | string;
    commission: number | string;
    gst_on_fees: number | string;
    posted_at: string;
    tds_exempt?: boolean | null;
  };
  const snaps: Snap[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("order_financial_snapshots")
      .select("seller_id, gross, taxable, tcs, tds, commission, gst_on_fees, posted_at, tds_exempt")
      .not("posted_at", "is", null)
      .gte("posted_at", since)
      .order("posted_at")
      .order("order_id")
      .order("seller_id")
      .range(from, from + 999);
    if (error) throw new Error(`tax report read failed: ${error.message}`);
    const page = (data ?? []) as Snap[];
    snaps.push(...page);
    if (page.length < 1000) break;
  }
  // A ₹0 parcel (a free test order) is marked posted with nothing posted.
  const posted = snaps.filter(s => num(s.gross) !== 0);
  const sellerIds = [...new Set(posted.map(s => s.seller_id))];
  const [{ data: sellers }, scopes] = await Promise.all([
    sellerIds.length
      ? sb.from("sellers").select("user_id, business_name, pan_number").in("user_id", sellerIds)
      : Promise.resolve({ data: [] as Array<{ user_id: string; business_name: string | null; pan_number: string | null }> }),
    getSellerSupplyScopes(sellerIds)
  ]);
  const sellerById = new Map(
    ((sellers ?? []) as Array<{ user_id: string; business_name: string | null; pan_number: string | null }>).map(s => [s.user_id, s])
  );

  const istMonth = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 7);
  const rows = new Map<string, TaxRow>();
  for (const s of posted) {
    const month = istMonth(s.posted_at);
    const key = `${month}|${s.seller_id}`;
    let r = rows.get(key);
    if (!r) {
      const who = sellerById.get(s.seller_id);
      r = {
        month,
        seller_id: s.seller_id,
        business_name: who?.business_name ?? null,
        pan_number: who?.pan_number?.trim() || null,
        gst_number: scopes.get(s.seller_id)?.gstin ?? null,
        parcels: 0,
        gross: 0,
        taxable: 0,
        tcs: 0,
        tds: 0,
        commission: 0,
        gst_on_fees: 0,
        tds_exempt_taxable: 0
      };
      rows.set(key, r);
    }
    r.parcels += 1;
    r.gross = round2(r.gross + num(s.gross));
    r.taxable = round2(r.taxable + num(s.taxable));
    r.tcs = round2(r.tcs + num(s.tcs));
    r.tds = round2(r.tds + num(s.tds));
    r.commission = round2(r.commission + num(s.commission));
    r.gst_on_fees = round2(r.gst_on_fees + num(s.gst_on_fees));
    if (s.tds_exempt) r.tds_exempt_taxable = round2(r.tds_exempt_taxable + num(s.taxable));
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month) || (a.business_name ?? "").localeCompare(b.business_name ?? ""));
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type LedgerTxn = {
  id: string;
  kind: string;
  memo: string;
  created_at: string;
  seller_id: string | null;
  seller_name: string | null;
  order_no: string | null;
  entries: Array<{ account: string; debit: number; credit: number }>;
};

export async function listLedger(limit = 50): Promise<LedgerTxn[]> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("ledger_transactions")
    .select("id, kind, memo, created_at, seller_id, order_id, ledger_entries(account, debit, credit)")
    .order("created_at", { ascending: false })
    .limit(limit);
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    kind: string;
    memo: string;
    created_at: string;
    seller_id: string | null;
    order_id: string | null;
    ledger_entries: Array<{ account: string; debit: number; credit: number }>;
  }>;
  const sellerIds = [...new Set(rows.map(r => r.seller_id).filter((x): x is string => !!x))];
  const orderIds = [...new Set(rows.map(r => r.order_id).filter((x): x is string => !!x))];
  const [{ data: sellers }, { data: orders }] = await Promise.all([
    sellerIds.length ? sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds) : Promise.resolve({ data: [] }),
    orderIds.length ? sb.from("orders").select("id, order_no").in("id", orderIds) : Promise.resolve({ data: [] })
  ]);
  const sName = new Map(((sellers ?? []) as Array<{ user_id: string; business_name: string | null }>).map(s => [s.user_id, s.business_name]));
  const oNo = new Map(((orders ?? []) as Array<{ id: string; order_no: string }>).map(o => [o.id, o.order_no]));
  return rows.map(r => ({
    id: r.id,
    kind: r.kind,
    memo: r.memo,
    created_at: r.created_at,
    seller_id: r.seller_id,
    seller_name: r.seller_id ? sName.get(r.seller_id) ?? null : null,
    order_no: r.order_id ? oNo.get(r.order_id) ?? null : null,
    entries: r.ledger_entries.map(e => ({ account: e.account, debit: num(e.debit), credit: num(e.credit) }))
  }));
}

/** Sellers for the adjustment picker. */
export async function listSellersBrief(): Promise<Array<{ user_id: string; business_name: string | null; seller_code: string | null }>> {
  const { data } = await supabaseAdmin().from("sellers").select("user_id, business_name, seller_code").order("business_name");
  return (data ?? []) as Array<{ user_id: string; business_name: string | null; seller_code: string | null }>;
}

export async function generatePayouts(adminId: string): Promise<number> {
  const sb = supabaseAdmin();
  await sb.rpc("finance_post_eligible");
  const { data, error } = await sb.rpc("finance_generate_payouts", { p_admin: adminId });
  if (error) throw new Error(`finance_generate_payouts failed: ${error.message}`);
  return Number(data ?? 0);
}

export async function markPayoutPaid(payoutId: string, utr: string, adminId: string): Promise<string> {
  const { data, error } = await supabaseAdmin().rpc("finance_mark_payout_paid", { p_payout_id: payoutId, p_utr: utr, p_admin: adminId });
  if (error) throw new Error(`finance_mark_payout_paid failed: ${error.message}`);
  return String(data);
}

/** A credit (positive) or debit (negative) to a seller's balance, with a reason they see. */
export async function adjustSeller(input: { sellerId: string; amount: number; reason: string; reference: string; adminId: string }): Promise<string> {
  const { data, error } = await supabaseAdmin().rpc("finance_adjust", {
    p_seller_id: input.sellerId,
    p_amount: input.amount,
    p_reason: input.reason,
    p_reference: input.reference,
    p_admin: input.adminId,
    p_key: `adjustment:${crypto.randomUUID()}`
  });
  if (error) throw new Error(`finance_adjust failed: ${error.message}`);
  return String(data);
}

export type PayoutRow = {
  id: string;
  seller_id: string;
  seller_name: string | null;
  seller_code: string | null;
  net: number;
  status: string;
  utr: string | null;
  paid_at: string | null;
  created_at: string;
  balance: number;
  bank: { beneficiary_name: string; account_number: string; ifsc: string; bank_name: string } | null;
};

/** Payouts still to be sent, then the latest paid ones — with where to send the money. */
export async function listPayoutQueue(): Promise<PayoutRow[]> {
  const sb = supabaseAdmin();
  const [{ data: open }, { data: paid }] = await Promise.all([
    sb.from("payouts").select("*").in("status", ["pending", "payable", "processing", "failed"]).order("created_at", { ascending: true }).limit(200),
    sb.from("payouts").select("*").eq("status", "paid").order("paid_at", { ascending: false }).limit(20)
  ]);
  const rows = [...((open ?? []) as Array<Record<string, unknown>>), ...((paid ?? []) as Array<Record<string, unknown>>)];
  const sellerIds = [...new Set(rows.map(r => String(r.seller_id)))];
  const bankIds = [...new Set(rows.map(r => r.bank_account_id).filter((x): x is string => typeof x === "string"))];
  const [{ data: sellers }, { data: banks }] = await Promise.all([
    sellerIds.length ? sb.from("sellers").select("user_id, business_name, seller_code").in("user_id", sellerIds) : Promise.resolve({ data: [] }),
    bankIds.length ? sb.from("bank_accounts").select("id, beneficiary_name, account_number, ifsc, bank_name").in("id", bankIds) : Promise.resolve({ data: [] })
  ]);
  const sMap = new Map(((sellers ?? []) as Array<{ user_id: string; business_name: string | null; seller_code: string | null }>).map(s => [s.user_id, s]));
  const bMap = new Map(
    ((banks ?? []) as Array<{ id: string; beneficiary_name: string; account_number: string; ifsc: string; bank_name: string }>).map(b => [b.id, b])
  );
  const balances = new Map<string, number>();
  for (const id of sellerIds) {
    const { data } = await sb.rpc("seller_ledger_balance", { p_seller_id: id });
    balances.set(id, Number(data ?? 0));
  }
  return rows.map(r => {
    const b = typeof r.bank_account_id === "string" ? bMap.get(r.bank_account_id) : undefined;
    const s = sMap.get(String(r.seller_id));
    return {
      id: String(r.id),
      seller_id: String(r.seller_id),
      seller_name: s?.business_name ?? null,
      seller_code: s?.seller_code ?? null,
      net: Number(r.net),
      status: String(r.status),
      utr: (r.utr as string | null) ?? null,
      paid_at: (r.paid_at as string | null) ?? null,
      created_at: String(r.created_at),
      balance: balances.get(String(r.seller_id)) ?? 0,
      bank: b ? { beneficiary_name: b.beneficiary_name, account_number: b.account_number, ifsc: b.ifsc, bank_name: b.bank_name } : null
    };
  });
}
