import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { isR2Configured, presignUpload } from "@/lib/r2";

export const runtime = "nodejs"; // AWS SDK SigV4 signing needs Node.

// POST /api/admin/products/upload-url { filename, content_type, size }
// Returns a presigned PUT URL the browser uses to upload a product image
// directly to the PUBLIC R2 bucket, plus the stable CDN URL to persist.
// Admins reach this via the shared ProductForm on the admin product surface —
// the seller route (requireSeller) would 403 an admin.
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

export async function POST(req: Request) {
  const auth = await requireAdmin();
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
  const key = `products/${auth.userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  try {
    const { upload_url, public_url } = await presignUpload("public", key, contentType);
    return NextResponse.json({ ok: true, upload_url, public_url, key, content_type: contentType });
  } catch (e) {
    console.error("[admin/products/upload-url] presign failed", e);
    return NextResponse.json({ ok: false, reason: "presign_failed" }, { status: 500 });
  }
}
