import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { buildCart } from "./compute";
import { resolveStoredCoupon, validateCoupon } from "@/features/coupons/server";
import type { Cart } from "./types";

// Resolves the signed-in Supabase auth user's UUID, or null for a guest.
// The session cookie is set by the /login flow and refreshed by middleware.ts.
export async function getAuthUserId(): Promise<string | null> {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  return data.user?.id ?? null;
}

// Bearer-token variant for native clients (no cookies available): checks
// `Authorization: Bearer <supabase-jwt>` first, validating it against Auth
// directly, and falls back to the cookie-based path so web behavior (and
// every existing call site) is unchanged when the header is absent.
export async function getAuthUserIdFromRequest(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) return null;
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  }
  return getAuthUserId();
}

async function ensureCartId(userId: string): Promise<string> {
  const sb = await supabaseServer();
  const { data: existing } = await sb.from("carts").select("id").eq("user_id", userId).maybeSingle();
  if (existing?.id) return existing.id;
  // Upsert on the unique user_id index — two concurrent requests for the same
  // user (e.g. page load + add-to-cart) would otherwise race the SELECT/INSERT
  // and one would 23505 on carts_user_id_key.
  const { error: upsertErr } = await sb
    .from("carts")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (upsertErr) throw upsertErr;
  const { data, error } = await sb.from("carts").select("id").eq("user_id", userId).single();
  if (error) throw error;
  return data.id;
}

export async function readDbCart(userId: string): Promise<Cart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  const { data, error } = await sb
    .from("cart_items")
    .select("product_id, variant_id, qty, price_at_add")
    .eq("cart_id", cartId);
  if (error) throw error;
  return buildCart(
    (data ?? []) as { product_id: string; variant_id: string | null; qty: number; price_at_add: number }[],
    { resolveCoupon: subtotal => resolveStoredCoupon(userId, cartId, subtotal) }
  );
}

// Server-side product validity check used by /add and /update before mutating.
async function fetchProductForWrite(productId: string) {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("id, price, stock, approval_status, visible, b2c_available")
    .eq("id", productId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Variant-specific price/stock — the variant, not the parent product, is the
// source of truth once a product has any (migration 046).
async function fetchVariantForWrite(variantId: string, productId: string) {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("product_variants")
    .select("id, product_id, price, mrp, stock")
    .eq("id", variantId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.product_id !== productId) return null;
  return data;
}

async function productHasVariants(productId: string): Promise<boolean> {
  const sb = await supabaseServer();
  const { count } = await sb
    .from("product_variants")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);
  return (count ?? 0) > 0;
}

export type AddResult =
  | { ok: true; cart: Cart }
  | { ok: false; reason: "not_found" | "unavailable" | "out_of_stock" | "qty_capped" | "variant_required"; available?: number };

export async function addToDbCart(
  userId: string,
  productId: string,
  qty: number,
  variantId: string | null = null
): Promise<AddResult> {
  if (qty <= 0) return { ok: false, reason: "qty_capped", available: 0 };
  const product = await fetchProductForWrite(productId);
  if (!product) return { ok: false, reason: "not_found" };
  if (product.approval_status !== "approved" || !product.visible || !product.b2c_available) {
    return { ok: false, reason: "unavailable" };
  }

  let price = product.price;
  let stock = product.stock;
  if (variantId) {
    const variant = await fetchVariantForWrite(variantId, productId);
    if (!variant) return { ok: false, reason: "not_found" };
    price = variant.price ?? product.price;
    stock = variant.stock;
  } else if (await productHasVariants(productId)) {
    return { ok: false, reason: "variant_required" };
  }
  if (stock <= 0) return { ok: false, reason: "out_of_stock" };

  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  // cart_items.variant_id has two partial unique indexes, one for null and one
  // for not-null (migration 046) — PostgREST's .eq() never matches NULL, so
  // the no-variant case needs .is() instead.
  const existingQuery = sb.from("cart_items").select("id, qty").eq("cart_id", cartId).eq("product_id", productId);
  const { data: existing } = variantId
    ? await existingQuery.eq("variant_id", variantId).maybeSingle()
    : await existingQuery.is("variant_id", null).maybeSingle();

  const desired = (existing?.qty ?? 0) + qty;
  const finalQty = Math.min(desired, stock);

  if (existing) {
    const { error } = await sb
      .from("cart_items")
      .update({ qty: finalQty, price_at_add: price })
      .eq("id", existing.id);
    if (error) throw error;
  } else {
    const { error } = await sb
      .from("cart_items")
      .insert({ cart_id: cartId, product_id: productId, variant_id: variantId, qty: finalQty, price_at_add: price });
    if (error) throw error;
  }

  // Capping isn't a failure: the row was written at the stock-limited qty and
  // buildCart() already flags that line with a `qty_capped` issue for the UI.
  // Returning ok:false here discarded the freshly-computed cart and made the
  // route reply 409 with no payload, leaving the client cart stale.
  const cart = await readDbCart(userId);
  return { ok: true, cart };
}

export async function updateDbCartQty(
  userId: string,
  productId: string,
  qty: number,
  variantId: string | null = null
): Promise<AddResult> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);

  if (qty <= 0) {
    const delQuery = sb.from("cart_items").delete().eq("cart_id", cartId).eq("product_id", productId);
    if (variantId) await delQuery.eq("variant_id", variantId);
    else await delQuery.is("variant_id", null);
    return { ok: true, cart: await readDbCart(userId) };
  }

  const product = await fetchProductForWrite(productId);
  if (!product) return { ok: false, reason: "not_found" };

  let stock = product.stock;
  if (variantId) {
    const variant = await fetchVariantForWrite(variantId, productId);
    if (!variant) return { ok: false, reason: "not_found" };
    stock = variant.stock;
  }
  if (qty > stock) return { ok: false, reason: "qty_capped", available: stock };

  const updateQuery = sb.from("cart_items").update({ qty }).eq("cart_id", cartId).eq("product_id", productId);
  const { error } = variantId ? await updateQuery.eq("variant_id", variantId) : await updateQuery.is("variant_id", null);
  if (error) throw error;

  return { ok: true, cart: await readDbCart(userId) };
}

export async function removeFromDbCart(userId: string, productId: string, variantId: string | null = null): Promise<Cart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  const delQuery = sb.from("cart_items").delete().eq("cart_id", cartId).eq("product_id", productId);
  if (variantId) await delQuery.eq("variant_id", variantId);
  else await delQuery.is("variant_id", null);
  return readDbCart(userId);
}

export async function clearDbCart(userId: string): Promise<Cart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  await sb.from("cart_items").delete().eq("cart_id", cartId);
  return readDbCart(userId);
}

// Merge a guest cart into the DB cart on login.
// Conflict policy: max(existing_qty, guest_qty), then cap by stock.
export async function mergeGuestCart(
  userId: string,
  guestLines: { product_id: string; variant_id?: string | null; qty: number }[]
): Promise<Cart> {
  for (const g of guestLines) {
    if (!g.product_id || g.qty <= 0) continue;
    const variantId = g.variant_id ?? null;
    const product = await fetchProductForWrite(g.product_id);
    if (!product || product.approval_status !== "approved" || !product.visible || !product.b2c_available) continue;

    let price = product.price;
    let stock = product.stock;
    if (variantId) {
      const variant = await fetchVariantForWrite(variantId, g.product_id);
      if (!variant) continue;
      price = variant.price ?? product.price;
      stock = variant.stock;
    } else if (await productHasVariants(g.product_id)) {
      continue; // guest picked a variant product before variants existed on this device — drop the stale line
    }
    if (stock <= 0) continue;

    const sb = await supabaseServer();
    const cartId = await ensureCartId(userId);
    const existingQuery = sb.from("cart_items").select("id, qty").eq("cart_id", cartId).eq("product_id", g.product_id);
    const { data: existing } = variantId
      ? await existingQuery.eq("variant_id", variantId).maybeSingle()
      : await existingQuery.is("variant_id", null).maybeSingle();

    const desired = Math.max(existing?.qty ?? 0, g.qty);
    const finalQty = Math.min(desired, stock);

    if (existing) {
      await sb.from("cart_items").update({ qty: finalQty, price_at_add: price }).eq("id", existing.id);
    } else {
      await sb.from("cart_items").insert({
        cart_id: cartId,
        product_id: g.product_id,
        variant_id: variantId,
        qty: finalQty,
        price_at_add: price
      });
    }
  }
  return readDbCart(userId);
}

// Guest cart validation — body { lines: GuestLine[], applied_code? } returns a fully hydrated Cart.
// Guest coupons aren't persisted server-side; the client passes the code on every call.
export async function validateGuestCart(
  lines: { product_id: string; variant_id?: string | null; qty: number }[],
  appliedCode?: string | null
): Promise<Cart> {
  if (!appliedCode) return buildCart(lines);
  return buildCart(lines, {
    resolveCoupon: async subtotal => {
      const result = await validateCoupon(null, appliedCode, subtotal);
      return result.ok ? result.applied : null;
    }
  });
}
