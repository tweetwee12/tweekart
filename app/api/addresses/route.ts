import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { createAddress, listAddressesWithVerification } from "@/features/addresses/server";
import { validateAddress } from "@/features/addresses/types";
import { resolveAddressState } from "@/lib/address-state";

export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ items: [] }, { status: 401 });
  return NextResponse.json({ items: await listAddressesWithVerification(userId) });
}

export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  // The state comes from the pincode, not the keyboard (lib/address-state.ts):
  // GST and GSTR-8 are keyed on it. Before validation, so a client that sends a
  // misspelt — or no — state still saves the right one. Covers the app too.
  const pin = typeof body.pincode === "string" ? body.pincode.trim() : "";
  if (/^[1-9][0-9]{5}$/.test(pin)) {
    const st = await resolveAddressState(pin, typeof body.state === "string" ? body.state : null);
    if (!st.ok) return NextResponse.json({ ok: false, errors: { state: st.error } }, { status: 400 });
    body.state = st.state;
  }
  const result = validateAddress(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  const created = await createAddress(userId, result.value);
  return NextResponse.json({ ok: true, address: created });
}
