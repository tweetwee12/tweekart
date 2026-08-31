import { NextResponse } from "next/server";
import { createBuyNowOrder, createOrderFromCart, getAuthUserIdFromRequest } from "@/features/checkout/server";
import { countUserOrders, listUserOrders } from "@/features/orders/server";
import { unauthorizedJSON } from "@/lib/api-guard";
import type { PaymentMethod } from "@/features/orders/types";

// GET /api/orders?limit=30
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const url = new URL(req.url);
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam ? Number(limitParam) : undefined;

  const [orders, total] = await Promise.all([
    listUserOrders(userId, limit),
    countUserOrders(userId)
  ]);
  return NextResponse.json({ ok: true, orders, total });
}

// POST /api/orders
//   Cart mode:    { address_id, payment_method }
//   Buy-now mode: { address_id, payment_method, buy_now: { product_id, qty }, coupon_code }
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  const body = await req.json().catch(() => ({}));
  const addressId = String(body?.address_id ?? "");
  const paymentMethod = body?.payment_method as PaymentMethod;
  if (!addressId || (paymentMethod !== "razorpay" && paymentMethod !== "cod")) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const bn = body?.buy_now;
  const result =
    bn && typeof bn.product_id === "string"
      ? await createBuyNowOrder(
          userId,
          bn.product_id,
          Number(bn.qty) || 1,
          addressId,
          paymentMethod,
          body?.coupon_code ?? null,
          typeof bn.variant_id === "string" && bn.variant_id ? bn.variant_id : null
        )
      : await createOrderFromCart(userId, addressId, paymentMethod);

  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
