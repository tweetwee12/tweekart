import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { setSellerAlternatePhone } from "@/features/seller/alternate-phone";

// POST /api/seller/alternate-phone  { alternate_phone }
// Applies straight away — a contact number, not identity data (migration 090).
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  const body = await req.json().catch(() => ({}));
  const res = await setSellerAlternatePhone(auth.userId, body?.alternate_phone);
  if (!res.ok) return NextResponse.json(res, { status: res.reason === "invalid" ? 400 : 404 });
  return NextResponse.json(res);
}
