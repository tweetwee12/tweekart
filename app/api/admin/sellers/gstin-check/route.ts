import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { checkGstinRegister } from "@/features/seller/gstin-register";

// POST /api/admin/sellers/gstin-check  { gstin }
//
// "Check now" / "Re-check" on a seller application: asks the GST register
// afresh (one paid credit), bypassing the cache and the per-account cap, and
// stores the answer so the review list shows it from then on.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = (await req.json().catch(() => ({}))) as { gstin?: unknown };
  const result = await checkGstinRegister(String(body.gstin ?? ""), { userId: auth.userId, force: true });
  if (result.ok) return NextResponse.json(result);

  const status = result.reason === "invalid_gstin" ? 400 : 503;
  return NextResponse.json(result, { status });
}
