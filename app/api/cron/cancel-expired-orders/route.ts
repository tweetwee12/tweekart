import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyPaymentExpired } from "@/features/notifications/order-push";
import { EXPIRY_GRACE_MIN } from "@/lib/pricing";

// POST /api/cron/cancel-expired-orders
// Cancels pending_payment orders more than EXPIRY_GRACE_MIN past their
// expires_at and restores their reserved stock, then tells each customer by
// push. Called every 5 minutes by pg_cron through pg_net when an order is due
// (migration 113, PUSH_SCHEDULER_SECRET from Supabase Vault), and daily by
// Vercel Cron (CRON_SECRET) as a backup — it used to run only daily, so an
// abandoned checkout held its stock for up to a day.

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secrets = [process.env.CRON_SECRET, process.env.PUSH_SCHEDULER_SECRET].filter((s): s is string => !!s);
  if (secrets.length === 0) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const auth = req.headers.get("authorization") ?? "";
  if (!secrets.some(s => auth === `Bearer ${s}`)) {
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
    .lt("expires_at", new Date(Date.now() - EXPIRY_GRACE_MIN * 60_000).toISOString());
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
