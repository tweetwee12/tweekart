import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { deleteAddress, setAddressAlternatePhone } from "@/features/addresses/server";

/** PATCH { alternate_phone } — the one field a saved address can change (migration 090). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = await setAddressAlternatePhone(userId, id, body?.alternate_phone);
  if (!result.ok) {
    return NextResponse.json({ ok: false, errors: { alternate_phone: result.error } }, { status: result.status });
  }
  return NextResponse.json({ ok: true, address: result.address });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  await deleteAddress(userId, id);
  return NextResponse.json({ ok: true });
}
