import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { lookupHsnDescription } from "@/lib/hsn-lookup";
import { getHsnCode } from "@/features/admin/server/hsn";

// GET /api/hsn/lookup?code=84713010
//
// Any authenticated user (seller, admin and agent all reach this from the
// shared product form) — a read-only GST reference, not scoped data.
//
// The local HSN master (migration 076) answers first: it is the whole CBIC
// list, so it resolves offline and carries the admin-set GST rate. The live
// e-way-bill lookup is only consulted for a code the master does not have,
// and it needs EWAYBILL_* credentials that are usually absent, so it
// degrades to `ok: false` rather than failing the request.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const code = (new URL(req.url).searchParams.get("code") ?? "").trim();
  if (!/^\d{2,8}$/.test(code)) return NextResponse.json({ ok: false, reason: "invalid_code" }, { status: 400 });

  const local = await getHsnCode(code);
  if (local) {
    return NextResponse.json({
      ok: true,
      code: local.code,
      kind: local.kind,
      description: local.description,
      // `typical_gst_rate_pct` keeps its old name for the existing callers;
      // rate_source says whether it is this code's own rate or an inherited one.
      typical_gst_rate_pct: local.effective_rate_pct,
      rate_source: local.rate_source,
      rate_note: local.rate_note,
      usage_count: local.usage_count,
      source: "master"
    });
  }

  // Not in the master at all — most often a typed-in number that only ever
  // passed the "4–8 digits" check. Try the live API, then report honestly.
  const remote = await lookupHsnDescription(code);
  return NextResponse.json({ ...remote, typical_gst_rate_pct: null, rate_source: null, source: "live" });
}
