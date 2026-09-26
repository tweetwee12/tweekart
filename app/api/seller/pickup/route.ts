import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { updateSellerPickup } from "@/features/shipping/pickup";
import { checkPickupServiceability } from "@/lib/serviceability";

/**
 * PATCH /api/seller/pickup  { line1, city, state, pincode }
 *
 * A seller setting their own collection point. This used to be admin-only
 * (mailto: sellers@tweekart.com), which stopped working the moment a bad
 * pickup pincode could block their listings: "enter the nearest pincode Ekart
 * collects from" is not an instruction you can follow if you cannot edit the
 * field.
 *
 * `pickup_alias` is deliberately NOT accepted from this route. Which Ekart
 * alias a seller's parcels are collected under is ours to assign, not theirs
 * to name — `updateSellerPickup` drops the old alias when the address moves
 * and the next booking (or the admin page) registers the new one.
 */
export async function PATCH(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  // A suspended seller keeps read access but writes nothing, same as elsewhere.
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const draft = {
    line1: String(body?.line1 ?? ""),
    city: String(body?.city ?? ""),
    state: String(body?.state ?? ""),
    pincode: String(body?.pincode ?? "")
  };

  // Refuse a pincode Ekart will not collect from, before it is saved — the
  // whole point of letting them edit this is to land on one that works. An
  // unreachable lookup is allowed through; it is not the seller's fault and
  // the address is re-checked before their first parcel.
  const pickup = await checkPickupServiceability(draft.pincode);
  if (!pickup.collectible && pickup.reason === "no_pickup") {
    return NextResponse.json(
      { ok: false, reason: "pickup_not_serviceable", pincode: draft.pincode },
      { status: 409 }
    );
  }

  const result = await updateSellerPickup(auth.userId, draft);
  if (!result.ok) {
    const status = result.reason === "invalid" ? 400 : result.reason === "not_found" ? 404 : 500;
    return NextResponse.json(result, { status });
  }
  return NextResponse.json(result);
}
