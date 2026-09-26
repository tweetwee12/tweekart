import { NextResponse } from "next/server";
import { checkPickupServiceability } from "@/lib/serviceability";

// GET /api/serviceability/pickup?pincode=XXXXXX
//
// "Will Ekart collect a parcel from this pincode?" — the check behind every
// pickup-address field: the seller application form, the seller's own pickup
// address, and the admin's edit of it.
//
// Unauthenticated on purpose. An applicant filling in the signup form is not a
// seller yet and has no session to check against, and the answer is only the
// courier's own coverage map — no rate, no PII, nothing a competitor could not
// read off Ekart directly.
export async function GET(req: Request) {
  const pincode = new URL(req.url).searchParams.get("pincode") ?? "";
  return NextResponse.json(await checkPickupServiceability(pincode));
}
