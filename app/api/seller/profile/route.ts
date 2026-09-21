import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { submitSellerProfileChange } from "@/features/seller/profile";

// POST /api/seller/profile  { business_name, contact_phone, gst_number?, pan_number }
// Queues the edit for admin verification. Nothing on the seller record changes
// until an admin approves it — see features/seller/profile.ts.
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  // A suspended seller keeps read access but must not be able to move the
  // identity their payouts are filed against.
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const res = await submitSellerProfileChange(auth.userId, {
    business_name: String(body?.business_name ?? ""),
    contact_phone: String(body?.contact_phone ?? ""),
    gst_number: body?.gst_number == null ? null : String(body.gst_number),
    pan_number: String(body?.pan_number ?? "")
  });

  if (!res.ok) {
    // Validation and conflict reasons are the seller's to fix; anything else is
    // a write failure on our side.
    const known = new Set([
      "name_required",
      "name_too_long",
      "invalid_phone",
      "invalid_pan",
      "invalid_gst",
      // The GSTIN lock (migration 070): a verified GSTIN cannot be changed or
      // removed from here. The seller's route out is support, not this form.
      "gst_locked",
      "gst_locked_removal",
      "pan_gst_mismatch",
      "no_changes",
      "already_pending",
      "not_a_seller"
    ]);
    return NextResponse.json(res, { status: known.has(res.reason) ? 400 : 500 });
  }
  return NextResponse.json(res);
}
