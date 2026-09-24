import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyPaymentExpired } from "@/features/notifications/order-push";

// POST /api/cron/cancel-expired-orders
// Cancels pending_payment orders whose expires_at has elapsed and restores
// their reserved stock, then tells each customer by push. Scheduled daily in
// vercel.json (Hobby allows no more often); guarded with CRON_SECRET, which
// Vercel Cron sends as a bearer token.

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }

  const sb = supabaseAdmin();
  // The RPC returns only a count, so note which orders are due first, then
  // notify the ones it actually cancelled (a payment can land in between).
  const { data: due } = await sb
    .from("orders")
    .select("id")
    .eq("status", "pending_payment")
    .eq("payment_status", "pending")
    .lt("expires_at", new Date().toISOString());
  const dueIds = ((due ?? []) as Array<{ id: string }>).map(r => r.id);

  const { data, error } = await sb.rpc("cancel_expired_orders");
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  if (dueIds.length > 0) {
    const { data: cancelled } = await sb.from("orders").select("id").in("id", dueIds).eq("status", "cancelled");
    notifyPaymentExpired(((cancelled ?? []) as Array<{ id: string }>).map(r => r.id));
  }
  return NextResponse.json({ ok: true, cancelled: data ?? 0 });
}

// Allow GET for Vercel Cron, which only issues GETs.
export const GET = POST;
