import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { isR2Configured, presignUpload } from "@/lib/r2";
import { RECEIPT_ALLOWED_TYPES, RECEIPT_MAX_BYTES } from "@/features/b2b/types";

export const runtime = "nodejs"; // AWS SDK SigV4 signing needs Node.

// POST /api/payments/b2b/receipt/upload-url { order_id, content_type, size, filename }
// Step 1 of the receipt upload: validate the order, then issue a presigned PUT
// URL into the PRIVATE R2 bucket. The browser PUTs the file, then calls
// POST /api/payments/b2b/receipt with the returned key to record the receipt.
export async function POST(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  if (!isR2Configured()) {
    return NextResponse.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const contentType = String(body?.content_type ?? "");
  const filename = String(body?.filename ?? "");
  const size = Number(body?.size ?? 0);

  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  if (!RECEIPT_ALLOWED_TYPES.includes(contentType as (typeof RECEIPT_ALLOWED_TYPES)[number])) {
    return NextResponse.json({ ok: false, reason: "unsupported_type" }, { status: 400 });
  }
  if (!Number.isFinite(size) || size <= 0 || size > RECEIPT_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "too_large" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("b2b_orders")
    .select("id, user_id, status")
    .eq("id", orderId)
    .maybeSingle();
  if (!order || order.user_id !== auth.userId) {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  }
  if (order.status !== "verification_pending") {
    return NextResponse.json({ ok: false, reason: "already_verified" }, { status: 409 });
  }

  const ext = filename.split(".").pop()?.toLowerCase() ?? "bin";
  const key = `b2b-receipts/${auth.userId}/${order.id}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  try {
    const { upload_url } = await presignUpload("private", key, contentType);
    return NextResponse.json({ ok: true, upload_url, key });
  } catch (e) {
    console.error("[b2b receipt upload-url] presign failed", e);
    return NextResponse.json({ ok: false, reason: "presign_failed" }, { status: 500 });
  }
}
