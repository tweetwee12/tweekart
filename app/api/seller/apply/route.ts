import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { submitSellerApplication } from "@/features/seller/server";

export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (
    !body?.business_name ||
    !body?.contact_phone ||
    !body?.contact_email ||
    // GSTIN is optional since 2026-10-05; one that is sent is checked (and
    // proved, when the 087 switch asks) by submitSellerApplication.
    !body?.pan_number ||
    !body?.pickup_address
  ) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const result = await submitSellerApplication(userId, {
    business_name: body.business_name,
    contact_phone: body.contact_phone,
    alternate_phone: typeof body.alternate_phone === "string" ? body.alternate_phone : undefined,
    contact_email: body.contact_email,
    gst_number: typeof body.gst_number === "string" ? body.gst_number : undefined,
    gst_enrolment_id: typeof body.gst_enrolment_id === "string" ? body.gst_enrolment_id : undefined,
    pan_number: body.pan_number,
    pickup_address: body.pickup_address,
    reason: body.reason,
    referral_code: typeof body.referral_code === "string" ? body.referral_code : undefined,
    agreement_accepted: body.agreement_accepted === true,
    agreement_version: typeof body.agreement_version === "string" ? body.agreement_version : undefined
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
