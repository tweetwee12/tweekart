import "server-only";
import crypto from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";
import { getAddress } from "@/features/addresses/server";
import type {
  CheckoutRevalidation,
  Order,
  OrderItem,
  OrderTotals,
  PaymentMethod,
  RevalidationIssue
} from "@/features/orders/types";

const FREE_DELIVERY_THRESHOLD = 999;
const DELIVERY_FEE = 49;
const COD_MAX = 30000;       // ₹30,000 cap for COD
const GST_RATE = 0.18;

export { getAuthUserId };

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
  cod_available: boolean;
  brand: { name: string } | null;
};

type CartLineRow = { product_id: string; qty: number; price_at_add: number };

async function readUserCartLines(userId: string): Promise<CartLineRow[]> {
  const sb = await supabaseServer();
  const { data: cart } = await sb.from("carts").select("id").eq("user_id", userId).maybeSingle();
  if (!cart) return [];
  const { data, error } = await sb
    .from("cart_items")
    .select("product_id, qty, price_at_add")
    .eq("cart_id", cart.id);
  if (error) throw error;
  return (data ?? []) as CartLineRow[];
}

async function fetchProducts(ids: string[]): Promise<Map<string, ProductRow>> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images,
      approval_status, visible, cod_available,
      brand:brands(name)
    `)
    .in("id", ids);
  if (error) throw error;
  return new Map(((data ?? []) as unknown as ProductRow[]).map(p => [p.id, p]));
}

function computeTotals(items: OrderItem[]): OrderTotals {
  const subtotal = items.reduce((s, it) => s + it.line_total, 0);
  const delivery_fee = subtotal === 0 || subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  const tax = Math.round(subtotal * GST_RATE);
  const total = subtotal + delivery_fee + tax;
  return { subtotal, discount: 0, delivery_fee, tax, total };
}

// Revalidates the cart against products at checkout time.
// Returns the *current* server-priced totals plus a per-line issue list.
export async function revalidateForCheckout(): Promise<CheckoutRevalidation> {
  const userId = await getAuthUserId();
  if (!userId) {
    return {
      valid: false,
      totals: { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 },
      issues: [],
      cod_eligible: false,
      cod_reason: "Sign in to check out"
    };
  }
  const lines = await readUserCartLines(userId);
  if (lines.length === 0) {
    return {
      valid: false,
      totals: { subtotal: 0, discount: 0, delivery_fee: 0, tax: 0, total: 0 },
      issues: [],
      cod_eligible: false,
      cod_reason: "Cart is empty"
    };
  }

  const productMap = await fetchProducts(lines.map(l => l.product_id));
  const issues: RevalidationIssue[] = [];
  const items: OrderItem[] = [];
  let valid = true;

  for (const line of lines) {
    const product = productMap.get(line.product_id);
    if (!product) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "deleted" });
      valid = false;
      continue;
    }
    if (product.approval_status !== "approved" || !product.visible) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "unpublished" });
      valid = false;
      continue;
    }
    if (product.stock <= 0) {
      issues.push({ product_id: line.product_id, kind: "unavailable", reason: "out_of_stock" });
      valid = false;
      continue;
    }
    let qty = line.qty;
    if (qty > product.stock) {
      issues.push({ product_id: line.product_id, kind: "qty_capped", available: product.stock });
      qty = product.stock;
    }
    if (line.price_at_add !== product.price) {
      issues.push({
        product_id: line.product_id,
        kind: "price_changed",
        old_price: line.price_at_add,
        new_price: product.price
      });
    }
    items.push({
      product_id: product.id,
      name: product.name,
      brand: product.brand?.name ?? null,
      condition: product.condition,
      image: product.images[0] ?? null,
      unit_price: product.price,
      qty,
      line_total: product.price * qty
    });
  }

  const totals = computeTotals(items);
  const allCod = items.every(i => productMap.get(i.product_id)?.cod_available !== false);
  const cod_eligible = valid && allCod && totals.total <= COD_MAX;
  const cod_reason = !valid
    ? "Resolve cart issues first"
    : !allCod
    ? "One or more items aren't eligible for COD"
    : totals.total > COD_MAX
    ? `COD limit is ₹${COD_MAX.toLocaleString("en-IN")}`
    : undefined;

  return { valid, totals, issues, cod_eligible, cod_reason };
}

function makeOrderNo(): string {
  const rand = () => Math.floor(1000 + Math.random() * 9000);
  return `TK-${rand()}-${rand()}`;
}

// Atomic-ish order creation. Re-runs revalidation against the freshest product
// rows, locks the prices into order_items, decrements stock, clears the cart.
// In production this should be a Postgres function/RPC running inside a transaction.
export async function createOrderFromCart(
  addressId: string,
  paymentMethod: PaymentMethod
): Promise<{ ok: true; order: Order } | { ok: false; reason: string; issues?: RevalidationIssue[] }> {
  const userId = await getAuthUserId();
  if (!userId) return { ok: false, reason: "not_authenticated" };

  const address = await getAddress(userId, addressId);
  if (!address) return { ok: false, reason: "address_not_found" };

  const reval = await revalidateForCheckout();
  if (!reval.valid) return { ok: false, reason: "cart_invalid", issues: reval.issues };
  if (paymentMethod === "cod" && !reval.cod_eligible) {
    return { ok: false, reason: "cod_ineligible", issues: reval.issues };
  }

  const sb = await supabaseServer();
  const lines = await readUserCartLines(userId);
  const productMap = await fetchProducts(lines.map(l => l.product_id));

  const items: OrderItem[] = lines.map(l => {
    const p = productMap.get(l.product_id)!;
    const qty = Math.min(l.qty, p.stock);
    return {
      product_id: p.id,
      name: p.name,
      brand: p.brand?.name ?? null,
      condition: p.condition,
      image: p.images[0] ?? null,
      unit_price: p.price,
      qty,
      line_total: p.price * qty
    };
  });
  const totals = computeTotals(items);

  const { data: orderRow, error: orderErr } = await sb
    .from("orders")
    .insert({
      order_no: makeOrderNo(),
      user_id: userId,
      address_id: addressId,
      address_snapshot: {
        name: address.name,
        phone: address.phone,
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        state: address.state,
        pincode: address.pincode
      },
      payment_method: paymentMethod,
      payment_status: "pending",
      status: "pending_payment",
      subtotal: totals.subtotal,
      discount: totals.discount,
      delivery_fee: totals.delivery_fee,
      tax: totals.tax,
      total: totals.total
    })
    .select("*")
    .single();
  if (orderErr || !orderRow) return { ok: false, reason: orderErr?.message ?? "insert_failed" };

  const { error: itemsErr } = await sb.from("order_items").insert(
    items.map(it => ({ ...it, order_id: orderRow.id }))
  );
  if (itemsErr) return { ok: false, reason: itemsErr.message };

  // Decrement stock per item. Race-condition-prone without a Postgres RPC —
  // production should wrap this in a `select … for update` transaction.
  for (const it of items) {
    const { error: rpcErr } = await sb.rpc("decrement_stock", {
      p_id: it.product_id,
      p_qty: it.qty
    });
    if (rpcErr) {
      // Fallback if the RPC isn't installed yet. (Supabase query builders are
      // thenables but expose no `.catch` — errors come back on the result.)
      const current = productMap.get(it.product_id)!;
      await sb
        .from("products")
        .update({ stock: Math.max(0, current.stock - it.qty) })
        .eq("id", it.product_id);
    }
  }

  return {
    ok: true,
    order: {
      id: orderRow.id,
      order_no: orderRow.order_no,
      status: "pending_payment",
      payment_method: paymentMethod,
      payment_status: "pending",
      totals,
      items,
      address_snapshot: orderRow.address_snapshot,
      estimated_delivery_at: orderRow.estimated_delivery_at ?? null,
      razorpay_order_id: null
    }
  };
}

export async function getOrder(userId: string, orderId: string): Promise<Order | null> {
  const sb = await supabaseServer();
  const { data: row } = await sb.from("orders").select("*").eq("user_id", userId).eq("id", orderId).maybeSingle();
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
  // Timing-safe compare.
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function markOrderPaid(orderId: string, paymentId: string, razorpayOrderId: string): Promise<void> {
  const sb = await supabaseServer();
  await sb
    .from("orders")
    .update({
      payment_status: "paid",
      razorpay_payment_id: paymentId,
      razorpay_order_id: razorpayOrderId,
      status: "placed",
      placed_at: new Date().toISOString()
    })
    .eq("id", orderId);
  // Clear cart after a confirmed payment.
  const userId = await getAuthUserId();
  if (userId) {
    const { data: cart } = await sb.from("carts").select("id").eq("user_id", userId).maybeSingle();
    if (cart) await sb.from("cart_items").delete().eq("cart_id", cart.id);
  }
}

export async function confirmCodOrder(orderId: string): Promise<void> {
  const sb = await supabaseServer();
  await sb
    .from("orders")
    .update({ status: "placed", placed_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("payment_method", "cod");
  const userId = await getAuthUserId();
  if (userId) {
    const { data: cart } = await sb.from("carts").select("id").eq("user_id", userId).maybeSingle();
    if (cart) await sb.from("cart_items").delete().eq("cart_id", cart.id);
  }
}

export async function attachRazorpayOrderId(orderId: string, rzpOrderId: string): Promise<void> {
  const sb = await supabaseServer();
  await sb.from("orders").update({ razorpay_order_id: rzpOrderId }).eq("id", orderId);
}
