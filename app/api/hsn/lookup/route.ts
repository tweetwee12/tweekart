import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { lookupHsnDescription } from "@/lib/hsn-lookup";

// Any authenticated user (seller, admin, agent all use this from the shared
// product form) — the lookup is a read-only GST reference, not scoped data.
export async function GET(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const code = (new URL(req.url).searchParams.get("code") ?? "").trim();
  if (!/^\d{4,8}$/.test(code)) return NextResponse.json({ ok: false, reason: "invalid_code" }, { status: 400 });

  return NextResponse.json(await lookupHsnDescription(code));
}
