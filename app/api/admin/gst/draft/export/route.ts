import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { loadDraft } from "@/features/admin/server/gstr8Draft";
import { buildDraftJson } from "@/features/admin/server/gstr8-json";
import { validateDraft } from "@/lib/gstr8/validate";
import { FINANCIAL_YEARS, MONTHS } from "@/lib/gstr8/types";
import { writeAuditLog } from "@/features/admin/audit";

// GET /api/admin/gst/draft/export?fy=2026-27&month=September
// The upload file built from the KEYED draft, as opposed to /api/admin/gst/export
// which builds one from orders. This is the utility's "Generate JSON File".
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const fy = url.searchParams.get("fy") ?? "";
  const month = url.searchParams.get("month") ?? "";
  if (!(FINANCIAL_YEARS as readonly string[]).includes(fy) || !(MONTHS as readonly string[]).includes(month)) {
    return NextResponse.json({ ok: false, reason: "invalid_period" }, { status: 400 });
  }

  const draft = await loadDraft(fy, month);

  // The utility refuses to generate while any sheet fails validation
  // ("There are validation Errors in the other sheets. Clear it first to
  // generate JSON file"), and so does this.
  const validation = validateDraft(draft);
  if (validation.errorCount > 0) {
    return NextResponse.json(
      { ok: false, reason: "validation_errors", errors: validation.errorCount },
      { status: 409 }
    );
  }

  const result = buildDraftJson(draft);
  if (!result.ok) return NextResponse.json(result, { status: 409 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gstr8_export",
    entity_id: null,
    action: "export",
    payload: {
      source: "draft",
      period: `${fy} ${month}`,
      tcs: draft.tcs.length,
      unrd: draft.unrd.length,
      amend: draft.amend.length,
      amend_unrd: draft.amendUnrd.length
    }
  });

  return new NextResponse(JSON.stringify(result.payload), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "no-store"
    }
  });
}
