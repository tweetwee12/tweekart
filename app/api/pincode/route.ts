import { NextResponse } from "next/server";
import { lookupPincode } from "@/lib/pincodeLookup";

// GET /api/pincode?pincode=XXXXXX
// Resolves an Indian pincode to its city (district) + state for form auto-fill.
// Safe to call publicly — no auth, no PII.
export async function GET(req: Request) {
  const pincode = new URL(req.url).searchParams.get("pincode") ?? "";
  const result = await lookupPincode(pincode);
  return NextResponse.json(result);
}
