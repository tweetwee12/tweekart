import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseServer } from "@/lib/supabase/server";
import { isR2Configured, presignUpload } from "@/lib/r2";
import { RETURN_PHOTO_MAX_BYTES, RETURN_PHOTO_TYPES } from "@/lib/return-reasons";

export const runtime = "nodejs"; // AWS SDK SigV4 signing needs Node.

// POST /api/returns/upload-url { order_id, content_type, size }
// Step 1 of a return photo (094): a presigned PUT into the PRIVATE bucket under
// return-photos/<user>/<order>/, so the key itself proves whose it is. The key
// is then sent with the return request, which re-checks that prefix.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  if (!isR2Configured()) return NextResponse.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });

  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const contentType = String(body?.content_type ?? "");
  const size = Number(body?.size ?? 0);
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  if (!(RETURN_PHOTO_TYPES as readonly string[]).includes(contentType)) {
    return NextResponse.json({ ok: false, reason: "unsupported_type" }, { status: 400 });
  }
  if (!Number.isFinite(size) || size <= 0 || size > RETURN_PHOTO_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "too_large" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: order } = await sb.from("orders").select("id").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!order) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const ext = contentType.split("/")[1].replace("jpeg", "jpg");
  const key = `return-photos/${userId}/${orderId}/${randomUUID()}.${ext}`;
  const upload = await presignUpload("private", key, contentType);
  return NextResponse.json({ ok: true, upload_url: upload.upload_url, key });
}
