import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { presignDownload } from "@/lib/r2";

// GET /api/admin/r2/download?key=<r2-object-key>
//
// Admin-only redirect to a freshly-minted, short-lived signed R2 GET URL.
// The signed URL is never embedded in page HTML, kept in browser history, or
// persisted — clicking the link mints one on demand and 302s straight to R2.
//
// Defence in depth:
//   * requireAdmin() — backend trust boundary (PRD §14.10).
//   * presignDownload() validates `key` against PRIVATE_DOWNLOAD_PREFIXES.
//   * Cache-Control: no-store — proxies / browsers must not retain the redirect.
//   * Referrer-Policy: no-referrer — R2 hostname doesn't receive the originating URL.

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const key = new URL(req.url).searchParams.get("key");
  if (!key) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  let signed: string;
  try {
    signed = await presignDownload(key, 60);
  } catch {
    return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  }

  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: signed,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}
