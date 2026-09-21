import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest, revalidateForCheckout } from "@/features/checkout/server";

// POST /api/checkout/revalidate
// Cart mode: {}. Buy-now mode: { buy_now: { product_id, qty }, coupon_code }.
// Either mode may add { address_id, payment_method }: delivery is priced at the
// courier's rate to that address, and COD changes the rate. Without an address
// the customer's default one is used (the Android app sends none).
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  const body = await req.json().catch(() => ({}));
  const ctx = {
    addressId: typeof body?.address_id === "string" && body.address_id ? body.address_id : null,
    paymentMethod: body?.payment_method === "cod" || body?.payment_method === "razorpay" ? body.payment_method : null
  };
  const bn = body?.buy_now;
  if (bn && typeof bn.product_id === "string") {
    return NextResponse.json(
      await revalidateForCheckout(
        userId,
        {
          productId: bn.product_id,
          variantId: typeof bn.variant_id === "string" && bn.variant_id ? bn.variant_id : null,
          qty: Number(bn.qty) || 1,
          couponCode: body?.coupon_code ?? null
        },
        ctx
      )
    );
  }
  return NextResponse.json(await revalidateForCheckout(userId, undefined, ctx));
}
