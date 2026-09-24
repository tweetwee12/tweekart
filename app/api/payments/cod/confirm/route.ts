import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { confirmCodOrder, getAuthUserIdFromRequest } from "@/features/checkout/server";
import { COD_MAX } from "@/lib/pricing";
import { notifyOrderPlaced } from "@/features/notifications/order-push";

// POST /api/payments/cod/confirm { order_id }
// Re-checks COD eligibility against the *order snapshot* (not the cart, which
// has already been cleared by place_order) and idempotently marks the order
// as placed.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, user_id, payment_method, status, total")
    .eq("id", orderId)
    .maybeSingle();

  if (!order || order.user_id !== userId) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (order.payment_method !== "cod") return NextResponse.json({ ok: false, reason: "wrong_method" }, { status: 400 });
  if (order.status === "cancelled") return NextResponse.json({ ok: false, reason: "order_cancelled" }, { status: 409 });

  // Snapshot-based eligibility check: total is already locked, and any item
  // that became COD-ineligible after order creation should pull the rug.
  if (order.total > COD_MAX) {
    return NextResponse.json({ ok: false, reason: "cod_cap_exceeded" }, { status: 409 });
  }
  const { data: badItems } = await sb
    .from("order_items")
    .select("product_id, products!inner(cod_available)")
    .eq("order_id", orderId)
    .eq("products.cod_available", false);
  if (badItems && badItems.length > 0) {
    return NextResponse.json({ ok: false, reason: "cod_item_ineligible" }, { status: 409 });
  }

  const result = await confirmCodOrder(order.id, userId);
  if (result.transitioned) notifyOrderPlaced(order.id, "cod");
  return NextResponse.json({ ok: true, transitioned: result.transitioned });
}
