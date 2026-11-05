import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { saveSellerEnrolmentId } from "@/features/seller/enrolment";

// POST /api/seller/gst/enrolment  { enrolment_id }
// A seller with no GSTIN records their GST portal enrolment number
// (Notification 37/2023-CT, migration 102). Applies straight away.
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  const body = (await req.json().catch(() => ({}))) as { enrolment_id?: unknown };
  const res = await saveSellerEnrolmentId(auth.userId, String(body.enrolment_id ?? ""));
  if (res.ok) return NextResponse.json(res);
  const status = res.reason === "invalid_enrolment_id" ? 400 : res.reason === "has_gstin" ? 409 : 500;
  return NextResponse.json(res, { status });
}
