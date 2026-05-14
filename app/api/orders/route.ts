import { NextResponse } from "next/server";
import { createOrderFromCart } from "@/features/checkout/server";
import type { PaymentMethod } from "@/features/orders/types";

// POST /api/orders { address_id, payment_method }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const addressId = String(body?.address_id ?? "");
  const paymentMethod = body?.payment_method as PaymentMethod;
  if (!addressId || (paymentMethod !== "razorpay" && paymentMethod !== "cod")) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const result = await createOrderFromCart(addressId, paymentMethod);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
