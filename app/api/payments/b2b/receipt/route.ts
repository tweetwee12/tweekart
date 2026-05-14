import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { RECEIPT_ALLOWED_TYPES, RECEIPT_MAX_BYTES } from "@/features/b2b/types";

// POST /api/payments/b2b/receipt  (JSON)
// Step 2 of the receipt upload. The browser has already PUT the file to the
// PRIVATE R2 bucket via the presigned URL from /receipt/upload-url; here we
// just record the metadata.
//
// NOTE: the `file_url` column stores the R2 object KEY, not a URL — private
// receipts are never public. Readers resolve it to a short-lived signed GET
// URL via presignDownload() at request time (see features/admin/server.ts).
export async function POST(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const bankAccountId = String(body?.bank_account_id ?? "");
  const payerNote = body?.payer_note ? String(body.payer_note) : null;
  const key = String(body?.key ?? "");
  const fileName = String(body?.file_name ?? "");
  const fileSize = Number(body?.file_size ?? 0);
  const contentType = String(body?.content_type ?? "");

  if (!orderId || !key || !fileName) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  if (!RECEIPT_ALLOWED_TYPES.includes(contentType as (typeof RECEIPT_ALLOWED_TYPES)[number])) {
    return NextResponse.json({ ok: false, reason: "unsupported_type" }, { status: 400 });
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > RECEIPT_MAX_BYTES) {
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
  // The key is namespaced by user + order at presign time — re-check it here so a
  // valid presigned URL for one order can't be recorded against another.
  if (!key.startsWith(`b2b-receipts/${auth.userId}/${order.id}/`)) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const { error } = await sb.from("b2b_payment_receipts").insert({
    order_id: order.id,
    bank_account_id: bankAccountId || null,
    file_url: key, // stores the R2 object key — see note above
    file_name: fileName,
    file_size: fileSize,
    content_type: contentType,
    payer_note: payerNote,
    status: "verification_pending"
  });
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
