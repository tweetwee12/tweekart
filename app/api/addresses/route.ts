import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { createAddress, listAddressesWithVerification } from "@/features/addresses/server";
import { validateAddress } from "@/features/addresses/types";

export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ items: [] }, { status: 401 });
  return NextResponse.json({ items: await listAddressesWithVerification(userId) });
}

export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const result = validateAddress(body ?? {});
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  const created = await createAddress(userId, result.value);
  return NextResponse.json({ ok: true, address: created });
}
