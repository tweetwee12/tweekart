import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lineGstPct } from "@/lib/pricing";
import { findActiveTier, sortTiers } from "./pricing";
import type { B2BCart, B2BLine, B2BLineIssue, PriceTier } from "./types";

const GST_RATE = 0.18;
const FREE_DELIVERY_THRESHOLD = 25000;
const DELIVERY_FEE = 0;       // B2B contracts typically bundle freight; tweak per business rule.

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  stock: number;
  images: string[];
  approval_status: "approved" | "pending" | "rejected";
  visible: boolean;
  b2b_available: boolean;
  b2b_moq: number | null;
  brand: { name: string } | null;
};

async function ensureCartId(userId: string): Promise<string> {
  const sb = await supabaseServer();
  const { data: existing } = await sb.from("b2b_carts").select("id").eq("user_id", userId).maybeSingle();
  if (existing?.id) return existing.id;
  const { data, error } = await sb.from("b2b_carts").insert({ user_id: userId }).select("id").single();
  if (error) throw error;
  return data.id;
}

async function fetchProducts(ids: string[]): Promise<Map<string, ProductRow>> {
  if (ids.length === 0) return new Map();
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, stock, images,
      approval_status, visible, b2b_available, b2b_moq,
      brand:brands(name)
    `)
    .in("id", ids);
  if (error) throw error;
  return new Map(((data ?? []) as unknown as ProductRow[]).map(p => [p.id, p]));
}

async function fetchTiers(productIds: string[]): Promise<Map<string, PriceTier[]>> {
  if (productIds.length === 0) return new Map();
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("b2b_price_tiers")
    .select("id, product_id, label, min_qty, max_qty, unit_price")
    .in("product_id", productIds)
    .eq("active", true);
  if (error) throw error;
  const map = new Map<string, PriceTier[]>();
  for (const row of (data ?? []) as (PriceTier & { product_id: string })[]) {
    const list = map.get(row.product_id) ?? [];
    list.push({ id: row.id, label: row.label, min_qty: row.min_qty, max_qty: row.max_qty, unit_price: row.unit_price });
    map.set(row.product_id, sortTiers(list));
  }
  return map;
}

export async function buildB2BCart(rawLines: { product_id: string; qty: number }[]): Promise<B2BCart> {
  if (rawLines.length === 0) {
    return { lines: [], totals: { subtotal: 0, delivery_fee: 0, tax: 0, total: 0 }, can_checkout: false };
  }
  const ids = Array.from(new Set(rawLines.map(l => l.product_id)));
  const [productMap, tiersMap] = await Promise.all([fetchProducts(ids), fetchTiers(ids)]);

  const lines: B2BLine[] = rawLines.map(raw => {
    const product = productMap.get(raw.product_id);
    const issues: B2BLineIssue[] = [];
    let qty = raw.qty;

    if (!product) {
      return {
        product_id: raw.product_id,
        qty,
        active_tier: null,
        unit_price: 0,
        line_total: 0,
        issues: [{ kind: "unavailable", reason: "deleted" }],
        blocks_checkout: true
      };
    }
    const unavailable: B2BLine["issues"] = [];
    if (product.approval_status !== "approved" || !product.visible) {
      unavailable.push({ kind: "unavailable", reason: "unpublished" });
    } else if (!product.b2b_available) {
      unavailable.push({ kind: "unavailable", reason: "not_b2b" });
    } else if (product.stock <= 0) {
      unavailable.push({ kind: "unavailable", reason: "out_of_stock" });
    } else if (qty > product.stock) {
      issues.push({ kind: "qty_capped", available: product.stock });
      qty = product.stock;
    }
    if (unavailable.length > 0) {
      return {
        product_id: raw.product_id,
        qty: raw.qty,
        product: {
          slug: product.slug,
          name: product.name,
          brand: product.brand?.name ?? "",
          condition: product.condition,
          image: product.images[0] ?? null,
          stock: product.stock,
          moq: product.b2b_moq ?? 1,
          tiers: tiersMap.get(product.id) ?? []
        },
        active_tier: null,
        unit_price: 0,
        line_total: 0,
        issues: unavailable,
        blocks_checkout: true
      };
    }

    const moq = product.b2b_moq ?? 1;
    if (qty < moq) issues.push({ kind: "below_moq", moq });

    const tiers = tiersMap.get(product.id) ?? [];
    const active = findActiveTier(tiers, qty);
    if (!active) issues.push({ kind: "no_matching_tier" });

    const unit_price = active?.unit_price ?? 0;
    const blocks = !active || qty < moq;

    return {
      product_id: product.id,
      qty,
      product: {
        slug: product.slug,
        name: product.name,
        brand: product.brand?.name ?? "",
        condition: product.condition,
        image: product.images[0] ?? null,
        stock: product.stock,
        moq,
        tiers
      },
      active_tier: active,
      unit_price,
      line_total: blocks ? 0 : unit_price * qty,
      issues,
      blocks_checkout: blocks
    };
  });

  // GST-inclusive, matching the storefront (place_order) and the B2B RPC
  // (place_b2b_order, migration 028): tier prices already include GST, so the
  // tax is *extracted* from the subtotal — never added on top — and the total
  // is subtotal + delivery. Each line at the rate the database will stamp on
  // it (112, b2b_gst_rates_for_lines), summed and rounded once, as
  // b2b_order_recompute_tax does after the order is placed.
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  const { tax, rate } = await previewB2BTax(lines.filter(l => l.line_total > 0), subtotal);
  const delivery_fee = subtotal === 0 || subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  const total = subtotal + delivery_fee;
  const can_checkout = lines.length > 0 && lines.every(l => !l.blocks_checkout);

  return { lines, totals: { subtotal, delivery_fee, tax, total, gst_rate_pct: rate }, can_checkout };
}

/**
 * The GST inside a B2B cart at each line's own rate (112). Falls back to the
 * flat platform rate when the lookup is unavailable (a database without 112),
 * rather than failing the cart.
 */
async function previewB2BTax(
  lines: Array<{ product_id: string; unit_price: number; line_total: number }>,
  subtotal: number
): Promise<{ tax: number; rate: number | null }> {
  if (subtotal === 0 || lines.length === 0) return { tax: 0, rate: null };
  const { data, error } = await supabaseAdmin().rpc("b2b_gst_rates_for_lines", {
    p_lines: lines.map(l => ({ product_id: l.product_id, unit_price: l.unit_price }))
  });
  if (error) {
    console.error("[b2b-cart] b2b_gst_rates_for_lines failed:", error.message);
    return { tax: Math.round((subtotal * GST_RATE) / (1 + GST_RATE)), rate: null };
  }
  const rates = ((data ?? []) as Array<{ rate_pct: number | string | null }>).map(r => lineGstPct(r.rate_pct));
  const gst = lines.reduce((s, l, i) => s + (l.line_total * (rates[i] ?? 18)) / (100 + (rates[i] ?? 18)), 0);
  const distinct = new Set(rates);
  return { tax: Math.round(gst), rate: distinct.size === 1 ? [...distinct][0] : null };
}

export async function readB2BCart(userId: string): Promise<B2BCart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  const { data } = await sb.from("b2b_cart_items").select("product_id, qty").eq("cart_id", cartId);
  return buildB2BCart((data ?? []) as { product_id: string; qty: number }[]);
}

export async function upsertB2BLine(userId: string, productId: string, qty: number): Promise<B2BCart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);

  if (qty <= 0) {
    await sb.from("b2b_cart_items").delete().eq("cart_id", cartId).eq("product_id", productId);
    return readB2BCart(userId);
  }

  const { data: existing } = await sb
    .from("b2b_cart_items")
    .select("id")
    .eq("cart_id", cartId)
    .eq("product_id", productId)
    .maybeSingle();
  if (existing) {
    await sb.from("b2b_cart_items").update({ qty }).eq("id", existing.id);
  } else {
    await sb.from("b2b_cart_items").insert({ cart_id: cartId, product_id: productId, qty });
  }
  return readB2BCart(userId);
}

export async function clearB2BCart(userId: string): Promise<void> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  await sb.from("b2b_cart_items").delete().eq("cart_id", cartId);
}
