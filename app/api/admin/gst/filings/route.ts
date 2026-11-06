import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { parseFilingInput, recordFiling } from "@/features/admin/server/gstFilings";

// POST /api/admin/gst/filings
//   { gstin, period_year, period_month, arn, filed_on, filed_net, filed_igst,
//     filed_cgst, filed_sgst, note?, replace? }
//
// Records a GSTR-8 as filed and locks that month's draft (migration 105).
// A month already recorded needs `replace: true` — for correcting a mistyped
// ARN or amount — and the row it replaces goes into the audit log.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseFilingInput(body);
  if (!parsed.ok) return NextResponse.json(parsed, { status: 400 });

  const result = await recordFiling(auth.userId, parsed.value, { replace: body.replace === true });
  if (!result.ok) {
    const status = result.reason === "already_recorded" ? 409 : result.reason === "not_set_up" ? 503 : 400;
    return NextResponse.json(result, { status });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_filing",
    entity_id: result.row.id,
    action: result.previous ? "gst_filing_correct" : "gst_filing_record",
    payload: {
      return_type: "GSTR-8",
      state_code: result.row.state_code,
      gstin: result.row.gstin,
      period: `${result.row.period_year}-${String(result.row.period_month).padStart(2, "0")}`,
      arn: result.row.arn,
      filed_on: result.row.filed_on,
      filed: {
        net: result.row.filed_net,
        igst: result.row.filed_igst,
        cgst: result.row.filed_cgst,
        sgst: result.row.filed_sgst
      },
      generated: result.row.generated,
      previous: result.previous ?? null
    }
  });
  return NextResponse.json({ ok: true, filing: result.row });
}
