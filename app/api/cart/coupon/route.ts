import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { errorCopy, validateCoupon } from "@/features/coupons/server";
import { buildCart } from "@/features/cart/compute";

async function getUserCart(userId: string) {
  const sb = await supabaseServer();
  const { data } = await sb.from("carts").select("id").eq("user_id", userId).maybeSingle();
  return data?.id ?? null;
}

async function getUserCartSubtotal(userId: string): Promise<number> {
  const sb = await supabaseServer();
  const cartId = await getUserCart(userId);
  if (!cartId) return 0;
  const { data } = await sb.from("cart_items").select("product_id, variant_id, qty, price_at_add").eq("cart_id", cartId);
  const cart = await buildCart((data ?? []) as { product_id: string; variant_id: string | null; qty: number; price_at_add: number }[]);
  return cart.summary.subtotal;
}

// POST /api/cart/coupon  { code, guest_subtotal? }
// Guest carts pass the current subtotal so the server can validate without DB state.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "");
  if (!code) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const userId = await getAuthUserIdFromRequest(req);
  let subtotal = 0;
  let cartId: string | null = null;

  if (userId) {
    cartId = await getUserCart(userId);
    subtotal = await getUserCartSubtotal(userId);
  } else {
    subtotal = Math.max(0, Math.floor(Number(body?.guest_subtotal ?? 0)));
  }

  const result = await validateCoupon(userId, code, subtotal);
  if (!result.ok) {
    return NextResponse.json({ ok: false, reason: result.reason, message: errorCopy(result.reason) }, { status: 400 });
  }

  // Persist on the auth cart so subsequent reads pick it up automatically.
  if (userId && cartId) {
    const sb = await supabaseServer();
    await sb.from("carts").update({ applied_coupon_code: result.applied.code }).eq("id", cartId);
  }

  return NextResponse.json({ ok: true, applied: result.applied });
}

// DELETE /api/cart/coupon  — removes the stored coupon (auth) or no-op (guest).
export async function DELETE(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (userId) {
    const sb = await supabaseServer();
    const cartId = await getUserCart(userId);
    if (cartId) await sb.from("carts").update({ applied_coupon_code: null }).eq("id", cartId);
  }
  return NextResponse.json({ ok: true });
}
