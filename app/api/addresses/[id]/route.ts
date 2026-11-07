import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { deleteAddress, setAddressAlternatePhone, setDefaultAddress, updateAddress } from "@/features/addresses/server";
import { validateAddress } from "@/features/addresses/types";
import { resolveAddressState } from "@/lib/address-state";

/**
 * PATCH /api/addresses/:id — three shapes, told apart by what the body holds:
 *
 *   { alternate_phone }               add the second number (migration 090).
 *                                     What installed app builds send; its
 *                                     behaviour is unchanged.
 *   { is_default: true }              make this the default address.
 *   { label, name, phone, ... }       edit the whole address — the same fields
 *                                     and checks as POST /api/addresses, the
 *                                     state again taken from the pincode.
 */
const ADDRESS_FIELDS = ["label", "name", "phone", "line1", "line2", "city", "state", "pincode"] as const;

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

  if (ADDRESS_FIELDS.some(k => k in body)) {
    // GST and GSTR-8 are keyed on the state, so it comes from the pincode,
    // exactly as when the address was first saved (lib/address-state.ts).
    const pin = typeof body.pincode === "string" ? body.pincode.trim() : "";
    if (/^[1-9][0-9]{5}$/.test(pin)) {
      const st = await resolveAddressState(pin, typeof body.state === "string" ? body.state : null);
      if (!st.ok) return NextResponse.json({ ok: false, errors: { state: st.error } }, { status: 400 });
      body.state = st.state;
    }
    const valid = validateAddress(body);
    if (!valid.ok) return NextResponse.json({ ok: false, errors: valid.errors }, { status: 400 });
    const result = await updateAddress(userId, id, valid.value);
    if (!result.ok) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, address: result.address });
  }

  if (body.is_default === true && !("alternate_phone" in body)) {
    const result = await setDefaultAddress(userId, id);
    if (!result.ok) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, address: result.address });
  }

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
