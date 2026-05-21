import { NextResponse } from "next/server";
import { createBuyNowOrder, createOrderFromCart } from "@/features/checkout/server";
import type { PaymentMethod } from "@/features/orders/types";

// POST /api/orders
//   Cart mode:    { address_id, payment_method }
//   Buy-now mode: { address_id, payment_method, buy_now: { product_id, qty }, coupon_code }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const addressId = String(body?.address_id ?? "");
  const paymentMethod = body?.payment_method as PaymentMethod;
  if (!addressId || (paymentMethod !== "razorpay" && paymentMethod !== "cod")) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const bn = body?.buy_now;
  const result =
    bn && typeof bn.product_id === "string"
      ? await createBuyNowOrder(bn.product_id, Number(bn.qty) || 1, addressId, paymentMethod, body?.coupon_code ?? null)
      : await createOrderFromCart(addressId, paymentMethod);

  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
