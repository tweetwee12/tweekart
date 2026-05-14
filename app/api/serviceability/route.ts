import { NextResponse } from "next/server";
import { checkServiceability } from "@/lib/serviceability";

// GET /api/serviceability?pincode=XXXXXX
// Returns delivery serviceability + ETA + COD availability for a destination
// pincode, via Shiprocket. Safe to call publicly — no auth, no PII.
export async function GET(req: Request) {
  const pincode = new URL(req.url).searchParams.get("pincode") ?? "";
  const result = await checkServiceability(pincode);
  return NextResponse.json(result);
}
