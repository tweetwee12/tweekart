import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/cron/cancel-expired-orders
// Cancels pending_payment orders whose expires_at has elapsed and restores
// their reserved stock. Wire this to your scheduler (Vercel Cron, Supabase
// pg_cron, external) and guard with the CRON_SECRET header.

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }

  const sb = supabaseAdmin();
  const { data, error } = await sb.rpc("cancel_expired_orders");
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, cancelled: data ?? 0 });
}

// Allow GET for Vercel Cron, which only issues GETs.
export const GET = POST;
