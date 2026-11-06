import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { addChallan, parseChallanInput } from "@/features/admin/server/gstFilings";

// POST /api/admin/gst/challans
//   { gstin, period_year, period_month, cpin, cin?, bank_ref?, deposited_on,
//     tax_igst, tax_cgst, tax_sgst, interest?, late_fee?, note? }
//
// Records a PMT-06 challan paid against a TCS return period (migration 105).
// A CPIN can be recorded once.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseChallanInput(body);
  if (!parsed.ok) return NextResponse.json(parsed, { status: 400 });

  const result = await addChallan(auth.userId, parsed.value);
  if (!result.ok) {
    const status = result.reason === "duplicate_cpin" ? 409 : result.reason === "not_set_up" ? 503 : 400;
    return NextResponse.json(result, { status });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_challan",
    entity_id: result.row.id,
    action: "gst_challan_add",
    payload: { ...result.row }
  });
  return NextResponse.json({ ok: true, challan: result.row });
}
