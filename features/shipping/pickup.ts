import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { addAddress } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { buildPickupAddress } from "@/lib/shipment-booking";
import { checkPickupServiceability } from "@/lib/serviceability";
import { resolveAddressState } from "@/lib/address-state";
import { pickupStateConflict } from "@/lib/gst-invoice";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";

/**
 * A seller's pickup location, on our side and on Ekart's.
 *
 * `sellers.pickup_*` (migration 064) is the address; `ekart_pickup_alias` (068)
 * is the alias Ekart files it under (POST /api/v2/address). A shipment names
 * its pickup and return location by alias, so the two have to be linked before
 * a seller's first parcel can go out. That link is made lazily, at first
 * booking: registering every seller up front would fill the Ekart account with
 * addresses for sellers who may never ship.
 *
 * Service-role client throughout: callers have already passed requireSeller()
 * or requireAdmin(), and these columns are not for client roles.
 */

export type EnsurePickupResult =
  | { ok: true; alias: string }
  | { ok: false; reason: "no_pickup_address" | "not_configured" | "rejected" | "unreachable"; message: string };

const FIELD_LABEL: Record<string, string> = {
  address: "street address",
  city: "city",
  state: "state",
  pincode: "pincode",
  phone: "mobile number"
};

export async function ensureEkartPickup(sellerId: string): Promise<EnsurePickupResult> {
  const sb = supabaseAdmin();
  const [{ data: seller }, { data: app }] = await Promise.all([
    sb
      .from("sellers")
      .select(
        "user_id, business_name, courier_name, seller_code, contact_phone, pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias"
      )
      .eq("user_id", sellerId)
      .maybeSingle(),
    // Phone falls back to the application, the same way the live identity does
    // (features/seller/profile.ts).
    sb
      .from("seller_applications")
      .select("contact_phone")
      .eq("user_id", sellerId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);

  const s = seller as {
    user_id: string;
    business_name: string;
    courier_name: string | null;
    seller_code: string | null;
    contact_phone: string | null;
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    pickup_pincode: string | null;
    ekart_pickup_alias: string | null;
  } | null;
  if (!s) return { ok: false, reason: "no_pickup_address", message: "No seller record." };
  if (s.ekart_pickup_alias) return { ok: true, alias: s.ekart_pickup_alias };

  const a = app as { contact_phone: string | null } | null;
  const built = buildPickupAddress(
    {
      seller_id: s.user_id,
      seller_code: s.seller_code,
      business_name: s.business_name,
      courier_name: s.courier_name,
      line1: s.pickup_line1,
      city: s.pickup_city,
      state: s.pickup_state,
      pincode: s.pickup_pincode,
      phone: s.contact_phone ?? a?.contact_phone ?? null
    },
    Date.now()
  );
  if (!built.ok) {
    return {
      ok: false,
      reason: "no_pickup_address",
      message: `The pickup details are missing a valid ${built.missing.map(m => FIELD_LABEL[m]).join(", ")}.`
    };
  }

  const res = await addAddress(built.address);
  if (!res.ok) return res;

  // Only link it if nobody else did in the meantime; a concurrent booking may
  // have registered its own copy, and either alias names the same address.
  const { data: linked } = await sb
    .from("sellers")
    .update({ ekart_pickup_alias: res.data.alias, ekart_pickup_synced_at: new Date().toISOString() })
    .eq("user_id", sellerId)
    .is("ekart_pickup_alias", null)
    .select("ekart_pickup_alias")
    .maybeSingle();
  if (linked) return { ok: true, alias: res.data.alias };

  const { data: current } = await sb.from("sellers").select("ekart_pickup_alias").eq("user_id", sellerId).maybeSingle();
  const alias = (current as { ekart_pickup_alias: string | null } | null)?.ekart_pickup_alias;
  return { ok: true, alias: alias ?? res.data.alias };
}

export type PickupDraft = {
  line1: string;
  city: string;
  state: string;
  pincode: string;
  /**
   * Omitted: decide automatically (a changed address unlinks, an unchanged one
   * keeps its link). A string: link that Ekart pickup alias, as registered in
   * the Ekart portal; an empty string unlinks.
   */
  pickup_alias?: string;
  /**
   * English name for the Ekart alias (089). Omitted: unchanged. A string: set
   * it; an empty string clears it (back to the business name). Takes effect on
   * the next registration — an address already on Ekart keeps its alias.
   */
  courier_name?: string;
};

export type UpdatePickupResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "invalid"; field: keyof PickupDraft; message: string }
  | { ok: false; reason: "not_found" | "failed"; message: string };

/**
 * Admin edit of a seller's pickup address.
 *
 * Changing the address unlinks the Ekart alias, so the next booking registers
 * the new address instead of sending couriers to the old one. Parcels already
 * booked keep the address they were booked from.
 */
export async function updateSellerPickup(sellerId: string, draft: PickupDraft): Promise<UpdatePickupResult> {
  const line1 = (draft.line1 ?? "").trim();
  const city = (draft.city ?? "").trim();
  const pincode = (draft.pincode ?? "").trim();
  const explicitLink = typeof draft.pickup_alias === "string";
  const linkName = (draft.pickup_alias ?? "").trim();

  if (line1.length < 5) return { ok: false, reason: "invalid", field: "line1", message: "Enter the street address" };
  if (!city) return { ok: false, reason: "invalid", field: "city", message: "Enter the city" };
  if (!isValidPincode(pincode)) {
    return { ok: false, reason: "invalid", field: "pincode", message: "Enter a valid 6-digit pincode" };
  }
  // The state is the pincode's, never what was typed: supply-scope.ts decides
  // a no-GSTIN seller's own state from it, and with it CGST+SGST vs IGST on
  // every invoice; free text gave "Wb" and district names (lib/address-state.ts).
  const resolved = await resolveAddressState(pincode, draft.state);
  if (!resolved.ok) return { ok: false, reason: "invalid", field: "state", message: resolved.error };
  const state = resolved.state;
  // A GSTIN is per state. Sending goods from another state needs a GST
  // registration there too, so a pickup outside the GSTIN's state is refused.
  const conflict = pickupStateConflict((await getSellerSupplyScopes([sellerId])).get(sellerId)?.gstin, state);
  if (conflict) {
    return {
      ok: false,
      reason: "invalid",
      field: "state",
      message:
        `Your GSTIN is registered in ${conflict.gstinState}, so goods can only be sent from ${conflict.gstinState}. ` +
        `A pickup address in ${conflict.pickupState} needs a separate GST registration in ${conflict.pickupState}.`
    };
  }
  if (linkName.length > 36) {
    return { ok: false, reason: "invalid", field: "pickup_alias", message: "Ekart pickup aliases are at most 36 characters" };
  }
  const namingGiven = typeof draft.courier_name === "string";
  // Runs of whitespace collapse to one space. (Until 2026-11-07 this read /s+/,
  // which turned every lowercase "s" into a space.)
  const courierName = (draft.courier_name ?? "").trim().replace(/\s+/g, " ") || null;
  // Same rule as the sellers_courier_name check (089): English letters and
  // digits, a few separators, starting with a letter or digit.
  if (courierName && !/^[A-Za-z0-9][A-Za-z0-9 &.,'-]{0,59}$/.test(courierName)) {
    return {
      ok: false,
      reason: "invalid",
      field: "courier_name",
      message: "Use English letters and numbers only (up to 60 characters)"
    };
  }

  const sb = supabaseAdmin();
  const { data: current } = await sb
    .from("sellers")
    .select("pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias, courier_name")
    .eq("user_id", sellerId)
    .maybeSingle();
  if (!current) return { ok: false, reason: "not_found", message: "Seller not found" };
  const c = current as {
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    pickup_pincode: string | null;
    ekart_pickup_alias: string | null;
    courier_name: string | null;
  };
  const nameChanged = namingGiven && courierName !== c.courier_name;

  // The state follows the pincode, so a state that differs on its own is a
  // correction of the same doorstep, not a move. It is saved, but it must not
  // drop the Ekart alias: re-registering mints a second alias for the same
  // place and strands parcels booked against the first.
  const addressChanged = c.pickup_line1 !== line1 || c.pickup_city !== city || c.pickup_pincode !== pincode;
  const stateChanged = c.pickup_state !== state;
  // An explicitly given alias always wins. Otherwise a moved address drops the
  // old link — couriers must not be sent to the old address — and an unchanged
  // one keeps it.
  const nextLink = explicitLink ? linkName || null : addressChanged ? null : c.ekart_pickup_alias;
  if (!addressChanged && !stateChanged && !nameChanged && nextLink === c.ekart_pickup_alias) {
    return { ok: true, changed: false };
  }

  const linkChanged = nextLink !== c.ekart_pickup_alias;
  const { error } = await sb
    .from("sellers")
    .update({
      pickup_line1: line1,
      pickup_city: city,
      pickup_state: state,
      pickup_pincode: pincode,
      ...(nameChanged ? { courier_name: courierName } : {}),
      ...(linkChanged
        ? { ekart_pickup_alias: nextLink, ekart_pickup_synced_at: nextLink ? new Date().toISOString() : null }
        : {})
    })
    .eq("user_id", sellerId);
  if (error) return { ok: false, reason: "failed", message: error.message };
  return { ok: true, changed: true };
}

export type PickupBlock = { reason: "no_pickup_address" | "pickup_not_serviceable"; pincode?: string };

/**
 * Why this seller cannot list a product yet, or null when nothing stops them.
 *
 * A listing is a promise that a courier will come and collect the thing. If
 * the seller has no pickup address, or sits on a pincode Ekart refuses to
 * collect from, that promise cannot be kept — so it is refused at the point
 * the listing is created rather than discovered by the first customer who
 * buys it.
 *
 * An unreachable Ekart returns null (not blocked). We cannot tell an outage
 * from a refusal, and a courier having a bad afternoon is no reason to stop a
 * seller working; the address is checked again before the parcel is booked.
 */
export async function pickupBlockFor(sellerId: string): Promise<PickupBlock | null> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("sellers")
    .select("pickup_line1, pickup_city, pickup_state, pickup_pincode")
    .eq("user_id", sellerId)
    .maybeSingle();
  const s = data as {
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    pickup_pincode: string | null;
  } | null;

  const pincode = (s?.pickup_pincode ?? "").trim();
  if (!s?.pickup_line1?.trim() || !s.pickup_city?.trim() || !s.pickup_state?.trim() || !pincode) {
    return { reason: "no_pickup_address" };
  }

  const check = await checkPickupServiceability(pincode);
  if (!check.collectible && check.reason === "no_pickup") {
    return { reason: "pickup_not_serviceable", pincode };
  }
  return null;
}
