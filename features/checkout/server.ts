import "server-only";
import type { BuyerGst } from "@/lib/gst/buyer-gstin";
import crypto from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { promisedDeliveryAt } from "@/lib/order-journey";
import { getAuthUserId, getAuthUserIdFromRequest } from "@/features/cart/server";
import { getAddress } from "@/features/addresses/server";
import { releaseDeadCouponUses, resolveStoredCoupon, validateCoupon, errorCopy } from "@/features/coupons/server";
import { COD_MAX, PENDING_ORDER_TTL_MIN, computeTax, lineGstPct } from "@/lib/pricing";
import { checkoutPincode, quoteDelivery, type DeliveryQuote } from "@/features/shipping/pricing";
import { getSellerSupplyScopes, intrastateViolations } from "@/features/seller/supply-scope";
import { checkoutTaxSplit, type CheckoutTaxSplit } from "@/lib/gst-invoice";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import type {
  CheckoutRevalidation,
  CouponResult,
  Order,
  OrderItem,
  OrderTotals,
  PaymentMethod,
  RevalidationIssue
} from "@/features/orders/types";

export { getAuthUserId, getAuthUserIdFromRequest };

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  approval_status: "approved" | "pending" | "rejected";
  visible: boolean;
  b2c_available: boolean;
  cod_available: boolean;
  seller_id: string | null;
  brand: { name: string } | null;
};

type VariantRow = {
  id: string;
  product_id: string;
  price: number | null;
  mrp: number | null;
  stock: number;
  images: string[];
  attributes: Record<string, string>;
};

async function fetchVariants(ids: string[]): Promise<Map<string, VariantRow>> {
  if (ids.length === 0) return new Map();
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("product_variants")
    .select("id, product_id, price, mrp, stock, images, attributes")
    .in("id", ids);
  if (error) throw error;
  return new Map(((data ?? []) as VariantRow[]).map(v => [v.id, v]));
}

type CartLineRow = { product_id: string; variant_id: string | null; qty: number; price_at_add: number };

async function readUserCart(userId: string): Promise<{ cartId: string | null; lines: CartLineRow[]; couponCode: string | null }> {
  const sb = await supabaseServer();
  const { data: cart } = await sb
    .from("carts")
    .select("id, applied_coupon_code")
    .eq("user_id", userId)
    .maybeSingle();
  if (!cart) return { cartId: null, lines: [], couponCode: null };
  const { data, error } = await sb
    .from("cart_items")
    .select("product_id, variant_id, qty, price_at_add")
    .eq("cart_id", cart.id);
  if (error) throw error;
  return {
    cartId: cart.id,
    lines: (data ?? []) as CartLineRow[],
    couponCode: (cart as { applied_coupon_code: string | null }).applied_coupon_code ?? null
  };
}

async function fetchProducts(ids: string[]): Promise<Map<string, ProductRow>> {
  if (ids.length === 0) return new Map();
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images,
      approval_status, visible, b2c_available, cod_available, seller_id,
      brand:brands(name)
    `)
    .in("id", ids);
  if (error) throw error;
  return new Map(((data ?? []) as unknown as ProductRow[]).map(p => [p.id, p]));
}

// Revalidates the cart against products at checkout time.
// Returns the *current* server-priced totals (incl. applied coupon) plus
// a per-line issue list. The PRD §14.2 trust boundary check.
export type BuyNowInput = { productId: string; variantId?: string | null; qty: number; couponCode?: string | null };

/**
 * Where and how the order will be paid for — both change the delivery charge.
 * Without an address the customer's default one is used; with none at all the
 * charge is reported as pending rather than as a misleading zero.
 */
export type DeliveryContext = { addressId?: string | null; paymentMethod?: PaymentMethod | null };

type DeliveryTotals = { fee: number; pending: boolean; parcels: number; eta_days: number | null };

async function priceDelivery(
  userId: string,
  lines: Array<{ product_id: string; qty: number }>,
  ctx: DeliveryContext,
  waivesDelivery: boolean
): Promise<DeliveryTotals> {
  if (lines.length === 0) return { fee: 0, pending: false, parcels: 0, eta_days: null };
  const pincode = await checkoutPincode(userId, ctx.addressId);
  if (!pincode) return { fee: 0, pending: true, parcels: 0, eta_days: null };
  const quote = await quoteDelivery(lines, pincode, ctx.paymentMethod === "cod");
  return {
    // A free-shipping coupon waives every parcel; seller-paid parcels are free anyway.
    fee: waivesDelivery ? 0 : quote.fee,
    pending: false,
    parcels: quote.parcels.length,
    eta_days: quote.eta_days
  };
}

/** The server's delivery quote in the shape the order RPCs take as p_delivery. */
function toRpcDelivery(quote: DeliveryQuote) {
  return quote.parcels.map(p => ({
    seller_id: p.seller_id,
    fee: p.fee,
    courier_quote: p.courier_quote,
    source: p.source
  }));
}

/**
 * The GST the order will carry, before it is placed: each line at the rate the
 * database will stamp on it (gst_rate_for_sale, migration 103 — seller status,
 * price slab, HSN), the coupon apportioned by value, rounded once — the same
 * sum order_recompute_tax() writes after placement. Display only. Falls back to
 * the platform rate if the lookup fails, rather than failing the checkout.
 *
 * Also split into CGST + SGST or IGST (checkoutTaxSplit) by each seller's state
 * against the delivery state — the same rule the sellers' invoices use. No
 * split when the rate lookup failed: there is nothing true to split.
 */
async function previewTax(
  items: Array<{ product_id: string; unit_price: number; line_total: number }>,
  subtotal: number,
  discount: number,
  sellerOf: Map<string, string | null>,
  deliveryState: string | null
): Promise<{ tax: number; split?: CheckoutTaxSplit }> {
  const factor = subtotal > 0 ? Math.max(0, subtotal - discount) / subtotal : 1;
  if (items.length === 0) return { tax: 0 };
  const { data, error } = await supabaseAdmin().rpc("gst_rates_for_lines", {
    p_lines: items.map(i => ({ product_id: i.product_id, unit_price: i.unit_price }))
  });
  if (error) {
    console.error("[checkout] gst_rates_for_lines failed:", error.message);
    return { tax: computeTax(Math.round(subtotal * factor)) };
  }
  const rates = (data ?? []) as Array<{ rate_pct: number | string | null; source?: string | null }>;
  const lines = items.map((it, i) => {
    const rate = lineGstPct(rates[i]?.rate_pct);
    return {
      gst: (it.line_total * factor * rate) / (100 + rate),
      rate_pct: rate,
      seller_id: sellerOf.get(it.product_id) ?? null,
      // No GSTIN / composition: a bill of supply, no GST at all (migration 102).
      charges_gst: rates[i]?.source !== "unregistered" && rates[i]?.source !== "composition"
    };
  });
  const tax = Math.round(lines.reduce((s, l) => s + l.gst, 0));

  let stateOf = new Map<string, string | null>();
  try {
    const sellerIds = lines.map(l => l.seller_id).filter((id): id is string => !!id);
    const scopes = await getSellerSupplyScopes(sellerIds);
    stateOf = new Map([...scopes].map(([id, sc]) => [id, sc.state_code]));
  } catch (e) {
    // Display only: the GST shows as one figure rather than failing checkout.
    console.error("[checkout] supply scopes for the tax split failed:", e instanceof Error ? e.message : e);
  }
  const split = checkoutTaxSplit(
    lines.map(l => ({
      gst: l.gst,
      rate_pct: l.rate_pct,
      supplier_state: l.seller_id ? stateOf.get(l.seller_id) ?? null : null,
      charges_gst: l.charges_gst
    })),
    stateCodeFromName(deliveryState),
    tax
  );
  return { tax, split };
}

/**
 * The delivery address's state for a checkout: the chosen address, else the
 * default one — the same choice checkoutPincode() makes for the delivery quote.
 */
async function checkoutState(userId: string, addressId?: string | null): Promise<string | null> {
  let q = supabaseAdmin().from("addresses").select("state").eq("user_id", userId);
  q = addressId ? q.eq("id", addressId) : q.order("is_default", { ascending: false }).order("created_at", { ascending: false });
  const { data } = await q.limit(1).maybeSingle();
  return (data as { state: string | null } | null)?.state ?? null;
}

/**
 * Items whose seller may sell only within their own state (no GSTIN, or a
 * composition taxpayer — Notifications 37/2023 and 36/2023, migration 102),
 * going to an address in another state. GST law says the operator shall not
 * allow those sales, so checkout refuses them.
 */
async function ownStateIssues(productIds: string[], deliveryState: string | null): Promise<RevalidationIssue[]> {
  const violations = await intrastateViolations(productIds, deliveryState);
  return violations.map(v => ({
    product_id: v.product_id,
    kind: "unavailable" as const,
    reason: "own_state_only" as const,
    seller_state: v.seller_state
  }));
}

export async function revalidateForCheckout(
  userId: string | null,
  buyNow?: BuyNowInput,
  ctx: DeliveryContext = {}
): Promise<CheckoutRevalidation> {
  // One read of the delivery state: it decides both the own-state rule and the
  // CGST + SGST / IGST split of the GST line.
  const deliveryState = userId ? await checkoutState(userId, ctx.addressId) : null;
  const result = await revalidateCore(userId, buyNow, ctx, deliveryState);
  if (!userId) return result;
  const productIds = buyNow ? [buyNow.productId] : (await readUserCart(userId)).lines.map(l => l.product_id);
  const extra = await ownStateIssues(productIds, deliveryState);
  if (extra.length === 0) return result;
  return { ...result, valid: false, issues: [...result.issues, ...extra] };
}

async function revalidateCore(
  userId: string | null,
  buyNow: BuyNowInput | undefined,
  ctx: DeliveryContext,
  deliveryState: string | null
): Promise<CheckoutRevalidation> {
  if (!userId) {
    return {
      valid: false,
      totals: { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 },
      issues: [],
      cod_eligible: false,
      cod_reason: "Sign in to check out"
    };
  }
  if (buyNow) return revalidateBuyNow(userId, buyNow, ctx, deliveryState);
  const { cartId, lines, couponCode } = await readUserCart(userId);
  if (!cartId || lines.length === 0) {
    return {
      valid: false,
      totals: { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 },
      issues: [],
      cod_eligible: false,
      cod_reason: "Cart is empty"
    };
  }

  const productMap = await fetchProducts(lines.map(l => l.product_id));
  const variantMap = await fetchVariants(lines.map(l => l.variant_id).filter((v): v is string => !!v));
  const issues: RevalidationIssue[] = [];
  const items: OrderItem[] = [];
  let valid = true;
  let allCod = true;

  for (const line of lines) {
    const product = productMap.get(line.product_id);
    if (!product) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "deleted" });
      valid = false;
      continue;
    }
    // Variant, not product, is the source of truth for price/stock once set
    // (migration 046) — a deleted/mismatched variant is treated the same as
    // a deleted product rather than silently falling back to the parent.
    const variant = line.variant_id ? variantMap.get(line.variant_id) : null;
    if (line.variant_id && (!variant || variant.product_id !== line.product_id)) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "deleted" });
      valid = false;
      continue;
    }
    if (product.approval_status !== "approved" || !product.visible || !product.b2c_available) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "unpublished" });
      valid = false;
      continue;
    }
    const price = variant ? variant.price ?? product.price : product.price;
    const stock = variant ? variant.stock : product.stock;
    const images = variant && variant.images.length > 0 ? variant.images : product.images;

    if (stock <= 0) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "out_of_stock" });
      valid = false;
      continue;
    }
    let qty = line.qty;
    if (qty > stock) {
      issues.push({ product_id: line.product_id, kind: "qty_capped", available: stock });
      qty = stock;
    }
    if (line.price_at_add !== price) {
      issues.push({
        product_id: line.product_id,
        kind: "price_changed",
        old_price: line.price_at_add,
        new_price: price
      });
    }
    if (product.cod_available === false) allCod = false;

    items.push({
      product_id: product.id,
      name: product.name,
      brand: product.brand?.name ?? null,
      condition: product.condition,
      image: images[0] ?? null,
      unit_price: price,
      qty,
      line_total: price * qty,
      variant_attributes: variant?.attributes ?? null
    });
  }

  const subtotal = items.reduce((s, it) => s + it.line_total, 0);

  // Apply coupon if any. resolveStoredCoupon already drops the code if it
  // turned invalid (expired, etc.) — so we just trust its output here.
  let discount = 0;
  let freeShipping = false;
  if (couponCode) {
    const applied = await resolveStoredCoupon(userId, cartId, subtotal);
    if (applied) {
      discount = applied.discount;
      freeShipping = applied.waives_delivery;
    }
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const delivery = await priceDelivery(userId, items, ctx, freeShipping);
  const delivery_fee = delivery.fee;
  // Prices are GST-inclusive — extract the embedded tax for display, do NOT
  // add it on top of afterDiscount. At each line's own rate (migration 103).
  const sellerOf = new Map([...productMap.values()].map(p => [p.id, p.seller_id] as const));
  const { tax, split: tax_split } = await previewTax(items, subtotal, discount, sellerOf, deliveryState);
  const total = afterDiscount + delivery_fee;
  const totals: OrderTotals = { subtotal, discount, delivery_fee, tax, total };

  const cod_eligible = valid && allCod && total <= COD_MAX;
  const cod_reason = !valid
    ? "Resolve cart issues first"
    : !allCod
    ? "One or more items aren't eligible for COD"
    : total > COD_MAX
    ? `COD limit is ₹${COD_MAX.toLocaleString("en-IN")}`
    : undefined;

  return {
    valid,
    totals,
    tax_split,
    issues,
    cod_eligible,
    cod_reason,
    delivery_pending: delivery.pending,
    delivery_parcels: delivery.parcels,
    delivery_eta_days: delivery.eta_days
  };
}

// Buy-now revalidation: validates a single product (no cart) and returns the
// same shape as cart revalidation, plus the single line item and an explicit
// coupon outcome the buy-now checkout can surface.
async function revalidateBuyNow(
  userId: string,
  input: BuyNowInput,
  ctx: DeliveryContext,
  deliveryState: string | null
): Promise<CheckoutRevalidation> {
  const empty: OrderTotals = { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 };
  const product = (await fetchProducts([input.productId])).get(input.productId);
  const issues: RevalidationIssue[] = [];

  if (!product) {
    issues.push({ product_id: input.productId, kind: "unavailable", reason: "deleted" });
    return { valid: false, totals: empty, issues, items: [], cod_eligible: false, cod_reason: "Product is no longer available" };
  }
  const variant = input.variantId ? (await fetchVariants([input.variantId])).get(input.variantId) : null;
  if (input.variantId && (!variant || variant.product_id !== input.productId)) {
    issues.push({ product_id: input.productId, kind: "unavailable", reason: "deleted" });
    return { valid: false, totals: empty, issues, items: [], cod_eligible: false, cod_reason: "Product is no longer available" };
  }
  if (product.approval_status !== "approved" || !product.visible || !product.b2c_available) {
    issues.push({ product_id: input.productId, kind: "unavailable", reason: "unpublished" });
    return { valid: false, totals: empty, issues, items: [], cod_eligible: false, cod_reason: "Product is no longer available" };
  }
  const price = variant ? variant.price ?? product.price : product.price;
  const stock = variant ? variant.stock : product.stock;
  const images = variant && variant.images.length > 0 ? variant.images : product.images;

  if (stock <= 0) {
    issues.push({ product_id: input.productId, kind: "unavailable", reason: "out_of_stock" });
    return { valid: false, totals: empty, issues, items: [], cod_eligible: false, cod_reason: "Out of stock" };
  }

  let qty = Math.max(1, Math.floor(input.qty) || 1);
  if (qty > stock) {
    issues.push({ product_id: input.productId, kind: "qty_capped", available: stock });
    qty = stock;
  }

  const item: OrderItem = {
    product_id: product.id,
    name: product.name,
    brand: product.brand?.name ?? null,
    condition: product.condition,
    image: images[0] ?? null,
    unit_price: price,
    qty,
    line_total: price * qty,
    variant_attributes: variant?.attributes ?? null
  };
  const subtotal = item.line_total;

  let discount = 0;
  let freeShipping = false;
  let coupon: CouponResult | undefined;
  const code = input.couponCode?.trim();
  if (code) {
    const res = await validateCoupon(userId, code, subtotal);
    if (res.ok) {
      discount = res.applied.discount;
      freeShipping = res.applied.waives_delivery;
      coupon = { ok: true, applied: res.applied };
    } else {
      coupon = { ok: false, reason: res.reason, message: errorCopy(res.reason) };
    }
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const delivery = await priceDelivery(userId, [item], ctx, freeShipping);
  const delivery_fee = delivery.fee;
  // GST-inclusive — extract embedded tax, do not add on top. At the line's own rate (103).
  const { tax, split: tax_split } = await previewTax(
    [item],
    subtotal,
    discount,
    new Map([[product.id, product.seller_id]]),
    deliveryState
  );
  const total = afterDiscount + delivery_fee;
  const totals: OrderTotals = { subtotal, discount, delivery_fee, tax, total };

  const cod_eligible = product.cod_available && total <= COD_MAX;
  const cod_reason = !product.cod_available
    ? "This item isn't eligible for COD"
    : total > COD_MAX
    ? `COD limit is ₹${COD_MAX.toLocaleString("en-IN")}`
    : undefined;

  return {
    valid: true,
    totals,
    tax_split,
    issues,
    items: [item],
    coupon,
    cod_eligible,
    cod_reason,
    delivery_pending: delivery.pending,
    delivery_parcels: delivery.parcels,
    delivery_eta_days: delivery.eta_days
  };
}

/**
 * The "Delivery by …" date shown on the order until Ekart gives its own:
 * the courier's transit days from checkout's quote plus the seller's dispatch
 * day (lib/order-journey.ts). Best effort — an order without one just shows
 * no date until the parcel is booked.
 */
async function stampPromisedDelivery(orderId: string, transitDays: number | null): Promise<void> {
  const at = promisedDeliveryAt(transitDays);
  if (!at) return;
  const { error } = await supabaseAdmin().from("orders").update({ estimated_delivery_at: at }).eq("id", orderId);
  if (error) console.error("promised_delivery_write_failed", { order_id: orderId, error: error.message });
}

// Atomic single-product order creation. Sibling of createOrderFromCart that
// delegates to the `place_buy_now_order` RPC (014_buy_now.sql). The cart is
// never read or cleared.
export async function createBuyNowOrder(
  userId: string | null,
  productId: string,
  qty: number,
  addressId: string,
  paymentMethod: PaymentMethod,
  couponCode?: string | null,
  variantId?: string | null,
  buyerGst: BuyerGst | null = null
): Promise<{ ok: true; order: Order } | { ok: false; reason: string; issues?: RevalidationIssue[] }> {
  if (!userId) return { ok: false, reason: "not_authenticated" };

  const address = await getAddress(userId, addressId);
  if (!address) return { ok: false, reason: "address_not_found" };
  // Ekart needs a second number on every shipment (migration 090).
  if (!address.alternate_phone) return { ok: false, reason: "address_needs_alternate_phone" };

  // GST law: a seller with no GSTIN, or a composition one, sells only within
  // their own state (migration 102). Checked against THIS order's address.
  const ownState = await ownStateIssues([productId], address.state);
  if (ownState.length) return { ok: false, reason: "own_state_only", issues: ownState };

  // place_buy_now_order counts coupon uses itself: free the dead ones first.
  if (couponCode) await releaseDeadCouponUses({ userId });

  // Priced here, from the order's own address and payment method — never
  // taken from the client (067).
  const delivery = await quoteDelivery(
    [{ product_id: productId, qty: Math.max(1, Math.floor(qty) || 1) }],
    address.pincode,
    paymentMethod === "cod"
  );

  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("place_buy_now_order", {
    p_user_id: userId,
    p_product_id: productId,
    p_qty: Math.max(1, Math.floor(qty) || 1),
    p_address_id: addressId,
    p_address_snapshot: {
      name: address.name,
      phone: address.phone,
      alternate_phone: address.alternate_phone,
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      // The customer's GSTIN for a GST invoice (optional), frozen with the
      // order: place_order stores the snapshot as-is and nothing rewrites it.
      ...(buyerGst ? { gstin: buyerGst.gstin, business_name: buyerGst.business_name } : {})
    },
    p_payment_method: paymentMethod,
    p_coupon_code: couponCode ?? null,
    p_expires_in_minutes: PENDING_ORDER_TTL_MIN,
    p_variant_id: variantId ?? null,
    p_delivery: toRpcDelivery(delivery)
  });

  if (error) return { ok: false, reason: normalizeRpcError(error.message) };

  const result = data as { order_id: string };
  await stampPromisedDelivery(result.order_id, delivery.eta_days);
  const order = await getOrder(userId, result.order_id);
  if (!order) return { ok: false, reason: "order_not_found_after_create" };
  return { ok: true, order };
}

// Atomic order creation. Delegates the trust-boundary work to the
// `place_order` Postgres RPC — see lib/supabase/migrations/001_checkout_hardening.sql.
// The RPC takes a row lock on every product in the cart, re-validates stock,
// re-applies the coupon, recomputes totals, decrements stock, and clears the
// cart, all in one transaction. No oversells, no client-amount trust.
export async function createOrderFromCart(
  userId: string | null,
  addressId: string,
  paymentMethod: PaymentMethod,
  buyerGst: BuyerGst | null = null
): Promise<{ ok: true; order: Order } | { ok: false; reason: string; issues?: RevalidationIssue[] }> {
  if (!userId) return { ok: false, reason: "not_authenticated" };

  const address = await getAddress(userId, addressId);
  if (!address) return { ok: false, reason: "address_not_found" };
  // Ekart needs a second number on every shipment (migration 090).
  if (!address.alternate_phone) return { ok: false, reason: "address_needs_alternate_phone" };

  const { couponCode, lines } = await readUserCart(userId);

  // GST law: a seller with no GSTIN, or a composition one, sells only within
  // their own state (migration 102). Checked against THIS order's address.
  const ownState = await ownStateIssues(lines.map(l => l.product_id), address.state);
  if (ownState.length) return { ok: false, reason: "own_state_only", issues: ownState };

  // place_order counts coupon uses itself: free the dead ones first.
  if (couponCode) await releaseDeadCouponUses({ userId });

  const delivery = await quoteDelivery(
    lines.map(l => ({ product_id: l.product_id, qty: l.qty })),
    address.pincode,
    paymentMethod === "cod"
  );

  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("place_order", {
    p_user_id: userId,
    p_address_id: addressId,
    p_address_snapshot: {
      name: address.name,
      phone: address.phone,
      alternate_phone: address.alternate_phone,
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      // The customer's GSTIN for a GST invoice (optional), frozen with the
      // order: place_order stores the snapshot as-is and nothing rewrites it.
      ...(buyerGst ? { gstin: buyerGst.gstin, business_name: buyerGst.business_name } : {})
    },
    p_payment_method: paymentMethod,
    p_coupon_code: couponCode,
    p_expires_in_minutes: PENDING_ORDER_TTL_MIN,
    p_delivery: toRpcDelivery(delivery)
  });

  if (error) {
    // The RPC raises descriptive exceptions like 'insufficient_stock:<uuid>',
    // 'unavailable:<uuid>', 'cod_ineligible:items', 'coupon_*' — surface as reason.
    return { ok: false, reason: normalizeRpcError(error.message) };
  }

  const result = data as { order_id: string };
  await stampPromisedDelivery(result.order_id, delivery.eta_days);
  const order = await getOrder(userId, result.order_id);
  if (!order) return { ok: false, reason: "order_not_found_after_create" };
  return { ok: true, order };
}

function normalizeRpcError(msg: string): string {
  // Strip the Postgres "ERROR: " prefix and drop the embedded uuid suffix
  // so the client gets a stable, switchable code.
  const cleaned = msg.replace(/^.*ERROR:\s*/i, "").trim();
  const colon = cleaned.indexOf(":");
  return colon >= 0 ? cleaned.slice(0, colon) : cleaned;
}

export async function getOrder(userId: string, orderId: string): Promise<Order | null> {
  const sb = await supabaseServer();
  const { data: row } = await sb
    .from("orders")
    .select("*")
    .eq("user_id", userId)
    .eq("id", orderId)
    .maybeSingle();
  if (!row) return null;
  const { data: items } = await sb.from("order_items").select("*").eq("order_id", orderId);
  return {
    id: row.id,
    order_no: row.order_no,
    status: row.status,
    payment_method: row.payment_method,
    payment_status: row.payment_status,
    totals: {
      subtotal: row.subtotal,
      discount: row.discount,
      delivery_fee: row.delivery_fee,
      tax: row.tax,
      total: row.total
    },
    items: (items ?? []) as OrderItem[],
    address_snapshot: row.address_snapshot,
    estimated_delivery_at: row.estimated_delivery_at,
    razorpay_order_id: row.razorpay_order_id
  };
}

// Razorpay signature verification — HMAC-SHA256(order_id|payment_id, key_secret).
export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) throw new Error("RAZORPAY_KEY_SECRET not configured");
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Idempotent paid-marking. Returns whether *this* call performed the transition.
// Safe to invoke from both the client verify route and the webhook.
export async function markOrderPaid(
  orderId: string,
  paymentId: string,
  razorpayOrderId: string
): Promise<{ ok: true; transitioned: boolean }> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("mark_order_paid", {
    p_order_id: orderId,
    p_razorpay_payment_id: paymentId,
    p_razorpay_order_id: razorpayOrderId
  });
  if (error) throw error;
  return { ok: true, transitioned: data === true };
}

export async function confirmCodOrder(
  orderId: string,
  userId: string
): Promise<{ ok: true; transitioned: boolean }> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("mark_cod_placed", {
    p_order_id: orderId,
    p_user_id: userId
  });
  if (error) throw error;
  return { ok: true, transitioned: data === true };
}

export async function attachRazorpayOrderId(
  orderId: string,
  userId: string,
  rzpOrderId: string
): Promise<void> {
  const sb = await supabaseServer();
  await sb
    .from("orders")
    .update({ razorpay_order_id: rzpOrderId })
    .eq("id", orderId)
    .eq("user_id", userId);
}
