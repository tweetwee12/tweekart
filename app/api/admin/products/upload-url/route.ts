import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { isR2Configured, presignUpload } from "@/lib/r2";
import { classifyProductMedia } from "@/lib/product-media";

export const runtime = "nodejs"; // AWS SDK SigV4 signing needs Node.

// POST /api/admin/products/upload-url { filename, content_type, size }
// Returns a presigned PUT URL the browser uses to upload a product image or
// video directly to the PUBLIC R2 bucket, plus the stable CDN URL to persist.
// Admins reach this via the shared ProductForm on the admin product surface —
// the seller route (requireSeller) would 403 an admin.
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

  if (!filename) return NextResponse.json({ ok: false, reason: "unsupported_type" }, { status: 400 });
  const media = classifyProductMedia(contentType, size);
  if (!media.ok) return NextResponse.json({ ok: false, reason: media.reason }, { status: 400 });

  const ext = filename.split(".").pop()?.toLowerCase() ?? (media.kind === "video" ? "mp4" : "jpg");
  const key = `products/${auth.userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  try {
    const { upload_url, public_url } = await presignUpload("public", key, contentType);
    return NextResponse.json({ ok: true, upload_url, public_url, key, content_type: contentType, kind: media.kind });
  } catch (e) {
    console.error("[admin/products/upload-url] presign failed", e);
    return NextResponse.json({ ok: false, reason: "presign_failed" }, { status: 500 });
  }
}
