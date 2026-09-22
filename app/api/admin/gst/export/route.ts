import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { getGstr8Working } from "@/features/admin/server/gstr8";
import { buildGstr8Json } from "@/features/admin/server/gstr8-json";
import { writeAuditLog } from "@/features/admin/audit";

// GET /api/admin/gst/export?y=2026&m=9
// The GSTR-8 upload payload for a period, as a file download. Admin only: it
// carries every seller's GSTIN and turnover for the month.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const year = Number(url.searchParams.get("y"));
  const month = Number(url.searchParams.get("m"));
  if (!Number.isInteger(year) || year < 2017 || year > 2100) {
    return NextResponse.json({ ok: false, reason: "invalid_year" }, { status: 400 });
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ ok: false, reason: "invalid_month" }, { status: 400 });
  }

  const working = await getGstr8Working(year, month);
  const result = buildGstr8Json(working);
  if (!result.ok) return NextResponse.json(result, { status: 409 });

  // Worth an audit entry: this is the moment a month's seller turnover leaves
  // the platform as a file, and a filing is made from it.
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gstr8_export",
    // audit_logs.entity_id is a uuid column and a return period is not one;
    // the period goes in the payload instead.
    entity_id: null,
    action: "export",
    payload: {
      period: `${year}-${String(month).padStart(2, "0")}`,
      rows: result.included,
      excluded: result.excluded,
      net: working.totals.net,
      tcs: working.totals.tcs
    }
  });

  return new NextResponse(JSON.stringify(result.payload), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      // A tax filing must never come from a cache.
      "Cache-Control": "no-store"
    }
  });
}
