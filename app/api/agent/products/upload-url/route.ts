import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { isR2Configured, presignUpload } from "@/lib/r2";

export const runtime = "nodejs"; // AWS SDK SigV4 signing needs Node.

// POST /api/agent/products/upload-url { filename, content_type, size }
// Returns a presigned PUT URL the browser uses to upload a product image
// directly to the PUBLIC R2 bucket, plus the stable CDN URL to persist.
// Agents reach this via the shared ProductForm when editing a referred
// seller's product — the seller route (requireSeller) would 403 an agent.
// The presign needs no sellerId; per-seller ownership is enforced on the
// product PATCH route, not on public image uploads.
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

export async function POST(req: Request) {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (!isR2Configured()) {
    return NextResponse.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const filename: string = String(body?.filename ?? "");
  const contentType: string = String(body?.content_type ?? "");
  const size = Number(body?.size ?? 0);

  if (!filename || !ALLOWED.includes(contentType)) {
    return NextResponse.json({ ok: false, reason: "unsupported_type" }, { status: 400 });
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ ok: false, reason: "too_large" }, { status: 400 });
  }

  const ext = filename.split(".").pop()?.toLowerCase() ?? "jpg";
  const key = `products/${auth.agent.user_id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  try {
    const { upload_url, public_url } = await presignUpload("public", key, contentType);
    return NextResponse.json({ ok: true, upload_url, public_url, key, content_type: contentType });
  } catch (e) {
    console.error("[agent/products/upload-url] presign failed", e);
    return NextResponse.json({ ok: false, reason: "presign_failed" }, { status: 500 });
  }
}
