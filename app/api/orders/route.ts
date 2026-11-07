import { NextResponse } from "next/server";
import { createBuyNowOrder, createOrderFromCart, getAuthUserIdFromRequest } from "@/features/checkout/server";
import { countUserOrders, listUserOrders } from "@/features/orders/server";
import { unauthorizedJSON } from "@/lib/api-guard";
import type { PaymentMethod } from "@/features/orders/types";
import { BUYER_GST_MESSAGE, parseBuyerGst } from "@/lib/gst/buyer-gstin";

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
//   Either mode, optional: gst_invoice: { gstin, business_name } — the customer's
//   own GSTIN for a GST invoice. Checked here (shape + check digit) before the
//   order exists; older app builds never send it and are unaffected.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  const body = await req.json().catch(() => ({}));
  const addressId = String(body?.address_id ?? "");
  const paymentMethod = body?.payment_method as PaymentMethod;
  if (!addressId || (paymentMethod !== "razorpay" && paymentMethod !== "cod")) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const gst = parseBuyerGst(body?.gst_invoice ?? null);
  if (!gst.ok) {
    return NextResponse.json({ ok: false, reason: gst.error, message: BUYER_GST_MESSAGE[gst.error] }, { status: 400 });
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
          typeof bn.variant_id === "string" && bn.variant_id ? bn.variant_id : null,
          gst.value
        )
      : await createOrderFromCart(userId, addressId, paymentMethod, gst.value);

  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
