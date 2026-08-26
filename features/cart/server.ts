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
    .select("product_id, qty, price_at_add")
    .eq("cart_id", cartId);
  if (error) throw error;
  return buildCart(
    (data ?? []) as { product_id: string; qty: number; price_at_add: number }[],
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

export type AddResult =
  | { ok: true; cart: Cart }
  | { ok: false; reason: "not_found" | "unavailable" | "out_of_stock" | "qty_capped"; available?: number };

export async function addToDbCart(userId: string, productId: string, qty: number): Promise<AddResult> {
  if (qty <= 0) return { ok: false, reason: "qty_capped", available: 0 };
  const product = await fetchProductForWrite(productId);
  if (!product) return { ok: false, reason: "not_found" };
  if (product.approval_status !== "approved" || !product.visible || !product.b2c_available) {
    return { ok: false, reason: "unavailable" };
  }
  if (product.stock <= 0) return { ok: false, reason: "out_of_stock" };

  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  const { data: existing } = await sb
    .from("cart_items")
    .select("id, qty")
    .eq("cart_id", cartId)
    .eq("product_id", productId)
    .maybeSingle();

  const desired = (existing?.qty ?? 0) + qty;
  const finalQty = Math.min(desired, product.stock);

  if (existing) {
    const { error } = await sb
      .from("cart_items")
      .update({ qty: finalQty, price_at_add: product.price })
      .eq("id", existing.id);
    if (error) throw error;
  } else {
    const { error } = await sb
      .from("cart_items")
      .insert({ cart_id: cartId, product_id: productId, qty: finalQty, price_at_add: product.price });
    if (error) throw error;
  }

  // Capping isn't a failure: the row was written at the stock-limited qty and
  // buildCart() already flags that line with a `qty_capped` issue for the UI.
  // Returning ok:false here discarded the freshly-computed cart and made the
  // route reply 409 with no payload, leaving the client cart stale.
  const cart = await readDbCart(userId);
  return { ok: true, cart };
}

export async function updateDbCartQty(userId: string, productId: string, qty: number): Promise<AddResult> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);

  if (qty <= 0) {
    await sb.from("cart_items").delete().eq("cart_id", cartId).eq("product_id", productId);
    return { ok: true, cart: await readDbCart(userId) };
  }

  const product = await fetchProductForWrite(productId);
  if (!product) return { ok: false, reason: "not_found" };
  if (qty > product.stock) return { ok: false, reason: "qty_capped", available: product.stock };

  const { error } = await sb
    .from("cart_items")
    .update({ qty })
    .eq("cart_id", cartId)
    .eq("product_id", productId);
  if (error) throw error;

  return { ok: true, cart: await readDbCart(userId) };
}

export async function removeFromDbCart(userId: string, productId: string): Promise<Cart> {
  const sb = await supabaseServer();
  const cartId = await ensureCartId(userId);
  await sb.from("cart_items").delete().eq("cart_id", cartId).eq("product_id", productId);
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
  guestLines: { product_id: string; qty: number }[]
): Promise<Cart> {
  for (const g of guestLines) {
    if (!g.product_id || g.qty <= 0) continue;
    const product = await fetchProductForWrite(g.product_id);
    if (!product || product.approval_status !== "approved" || !product.visible || !product.b2c_available || product.stock <= 0) continue;

    const sb = await supabaseServer();
    const cartId = await ensureCartId(userId);
    const { data: existing } = await sb
      .from("cart_items")
      .select("id, qty")
      .eq("cart_id", cartId)
      .eq("product_id", g.product_id)
      .maybeSingle();

    const desired = Math.max(existing?.qty ?? 0, g.qty);
    const finalQty = Math.min(desired, product.stock);

    if (existing) {
      await sb.from("cart_items").update({ qty: finalQty, price_at_add: product.price }).eq("id", existing.id);
    } else {
      await sb.from("cart_items").insert({
        cart_id: cartId,
        product_id: g.product_id,
        qty: finalQty,
        price_at_add: product.price
      });
    }
  }
  return readDbCart(userId);
}

// Guest cart validation — body { lines: GuestLine[], applied_code? } returns a fully hydrated Cart.
// Guest coupons aren't persisted server-side; the client passes the code on every call.
export async function validateGuestCart(
  lines: { product_id: string; qty: number }[],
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
