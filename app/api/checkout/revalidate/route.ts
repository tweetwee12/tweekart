import { NextResponse } from "next/server";
import { revalidateForCheckout } from "@/features/checkout/server";

// POST /api/checkout/revalidate
// Cart mode: empty body. Buy-now mode: { buy_now: { product_id, qty }, coupon_code }.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const bn = body?.buy_now;
  if (bn && typeof bn.product_id === "string") {
    return NextResponse.json(
      await revalidateForCheckout({
        productId: bn.product_id,
        qty: Number(bn.qty) || 1,
        couponCode: body?.coupon_code ?? null
      })
    );
  }
  return NextResponse.json(await revalidateForCheckout());
}
