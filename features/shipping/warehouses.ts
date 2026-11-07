import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { addAddress } from "@/lib/ekart";
import { buildPickupAddress } from "@/lib/shipment-booking";
import { resolveAddressState } from "@/lib/address-state";
import { checkPickupServiceability } from "@/lib/serviceability";
import { MAX_WAREHOUSES, warehouseFieldError, warehouseStateProblem, type WarehouseDraft } from "@/lib/warehouses";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";
import { ensureEkartPickup, updateSellerPickup, type EnsurePickupResult } from "./pickup";

/**
 * A seller's warehouses (migration 109): the places a parcel can be sent from.
 *
 * The MAIN warehouse is the seller's pickup address and is mirrored to
 * sellers.pickup_* by database triggers, so everything that reads those
 * columns keeps working. Edits to it go through `updateSellerPickup` — the one
 * function that knows when a moved address must drop its Ekart alias — and the
 * trigger carries them to the warehouse row. Other warehouses are edited here,
 * with the same rules.
 *
 * Reads tolerate the table being absent (before 109): a seller then has just
 * their pickup address, exactly as before.
 */

export type Warehouse = {
  id: string;
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
  active: boolean;
  /** Ekart holds this address (it has shipped from here at least once, or was registered). */
  registered: boolean;
};

const COLS = "id, seller_id, label, line1, city, state, pincode, is_default, active, ekart_pickup_alias, created_at";

type Row = {
  id: string;
  seller_id: string;
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
  active: boolean;
  ekart_pickup_alias: string | null;
};

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? ""));

const toWarehouse = (r: Row): Warehouse => ({
  id: r.id,
  label: r.label,
  line1: r.line1,
  city: r.city,
  state: r.state,
  pincode: r.pincode,
  is_default: r.is_default,
  active: r.active,
  registered: !!r.ekart_pickup_alias
});

/** Active warehouses, main first. `available` is false before migration 109. */
export async function listWarehouses(sellerId: string): Promise<{ available: boolean; items: Warehouse[] }> {
  const { data, error } = await supabaseAdmin()
    .from("seller_warehouses")
    .select(COLS)
    .eq("seller_id", sellerId)
    .eq("active", true)
    .order("is_default", { ascending: false })
    .order("created_at");
  if (missing(error)) return { available: false, items: [] };
  if (error) throw error;
  return { available: true, items: ((data ?? []) as Row[]).map(toWarehouse) };
}

async function getRow(sellerId: string, id: string): Promise<Row | null> {
  const { data, error } = await supabaseAdmin().from("seller_warehouses").select(COLS).eq("id", id).eq("seller_id", sellerId).maybeSingle();
  if (missing(error)) return null;
  if (error) throw error;
  return (data as Row | null) ?? null;
}

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; reason: "invalid"; field: keyof WarehouseDraft; message: string }
  | { ok: false; reason: "pickup_not_serviceable"; pincode: string }
  | { ok: false; reason: "too_many" | "not_found" | "not_set_up" | "failed"; message: string };

/** Shape, pincode → state, the one-state rule, and Ekart collecting from the pincode. */
async function validate(
  sellerId: string,
  draft: WarehouseDraft,
  exceptId: string | null
): Promise<{ ok: true; state: string } | Exclude<SaveResult, { ok: true }>> {
  const shape = warehouseFieldError(draft);
  if (shape) return { ok: false, reason: "invalid", ...shape };
  const pincode = draft.pincode.trim();
  const resolved = await resolveAddressState(pincode, draft.state);
  if (!resolved.ok) return { ok: false, reason: "invalid", field: "state", message: resolved.error };

  const [scopes, others] = await Promise.all([getSellerSupplyScopes([sellerId]), listWarehouses(sellerId)]);
  const problem = warehouseStateProblem({
    gstin: scopes.get(sellerId)?.gstin ?? null,
    state: resolved.state,
    otherStates: others.items.filter(w => w.id !== exceptId).map(w => w.state)
  });
  if (problem) return { ok: false, reason: "invalid", field: "state", message: problem };

  // A pincode Ekart refuses to collect from is refused before it is saved. An
  // unreachable lookup is let through; the booking checks the route again.
  const pickup = await checkPickupServiceability(pincode);
  if (!pickup.collectible && pickup.reason === "no_pickup") return { ok: false, reason: "pickup_not_serviceable", pincode };
  return { ok: true, state: resolved.state };
}

export async function addWarehouse(sellerId: string, draft: WarehouseDraft): Promise<SaveResult> {
  const current = await listWarehouses(sellerId);
  if (!current.available) return { ok: false, reason: "not_set_up", message: "Warehouses are not set up yet." };
  if (current.items.length >= MAX_WAREHOUSES) {
    return { ok: false, reason: "too_many", message: `A seller can have up to ${MAX_WAREHOUSES} warehouses.` };
  }
  const v = await validate(sellerId, draft, null);
  if (!v.ok) return v;
  // A seller with no pickup address yet: their first warehouse IS it, through
  // the pickup route, so the mirror and its rules stay in one place.
  if (current.items.length === 0) {
    const r = await updateSellerPickup(sellerId, { line1: draft.line1, city: draft.city, state: v.state, pincode: draft.pincode });
    if (!r.ok) return r.reason === "invalid" ? { ok: false, reason: "invalid", field: r.field as keyof WarehouseDraft, message: r.message } : { ok: false, reason: "failed", message: r.message };
    const after = await listWarehouses(sellerId);
    const main = after.items.find(w => w.is_default);
    if (main && draft.label.trim() && main.label !== draft.label.trim()) {
      await supabaseAdmin().from("seller_warehouses").update({ label: draft.label.trim() }).eq("id", main.id);
    }
    return main ? { ok: true, id: main.id } : { ok: false, reason: "failed", message: "Could not save the warehouse." };
  }
  const { data, error } = await supabaseAdmin()
    .from("seller_warehouses")
    .insert({
      seller_id: sellerId,
      label: draft.label.trim(),
      line1: draft.line1.trim(),
      city: draft.city.trim(),
      state: v.state,
      pincode: draft.pincode.trim(),
      is_default: false
    })
    .select("id")
    .single();
  if (error) return { ok: false, reason: "failed", message: error.message };
  return { ok: true, id: (data as { id: string }).id };
}

/**
 * Edit a warehouse. The main one goes through the pickup route (which drops
 * the Ekart alias only when the doorstep actually moves); another one drops
 * its own alias the same way, so the next parcel from it re-registers the new
 * address instead of sending a courier to the old one.
 */
export async function updateWarehouse(sellerId: string, id: string, draft: WarehouseDraft): Promise<SaveResult> {
  const row = await getRow(sellerId, id);
  if (!row || !row.active) return { ok: false, reason: "not_found", message: "That warehouse no longer exists." };
  const v = await validate(sellerId, draft, id);
  if (!v.ok) return v;
  const sb = supabaseAdmin();

  if (row.is_default) {
    const r = await updateSellerPickup(sellerId, { line1: draft.line1, city: draft.city, state: v.state, pincode: draft.pincode });
    if (!r.ok) return r.reason === "invalid" ? { ok: false, reason: "invalid", field: r.field as keyof WarehouseDraft, message: r.message } : { ok: false, reason: "failed", message: r.message };
    if (row.label !== draft.label.trim()) {
      const { error } = await sb.from("seller_warehouses").update({ label: draft.label.trim(), updated_at: new Date().toISOString() }).eq("id", id);
      if (error) return { ok: false, reason: "failed", message: error.message };
    }
    return { ok: true, id };
  }

  const moved = row.line1 !== draft.line1.trim() || row.city !== draft.city.trim() || row.pincode !== draft.pincode.trim();
  const { error } = await sb
    .from("seller_warehouses")
    .update({
      label: draft.label.trim(),
      line1: draft.line1.trim(),
      city: draft.city.trim(),
      state: v.state,
      pincode: draft.pincode.trim(),
      ...(moved ? { ekart_pickup_alias: null, ekart_pickup_synced_at: null } : {}),
      updated_at: new Date().toISOString()
    })
    .eq("id", id)
    .eq("seller_id", sellerId);
  if (error) return { ok: false, reason: "failed", message: error.message };
  return { ok: true, id };
}

/** Make a warehouse the main one (atomic in SQL); the pickup columns follow. */
export async function setMainWarehouse(sellerId: string, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { data, error } = await supabaseAdmin().rpc("set_main_warehouse", { p_seller_id: sellerId, p_warehouse_id: id });
  if (missing(error) || error?.code === "PGRST202") return { ok: false, reason: "not_set_up" };
  if (error) throw error;
  return data === "ok" ? { ok: true } : { ok: false, reason: String(data) };
}

/**
 * Stop offering a warehouse. Kept, not deleted: parcels already sent from it
 * name it. The main warehouse cannot be removed — make another main first.
 */
export async function removeWarehouse(sellerId: string, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const row = await getRow(sellerId, id);
  if (!row || !row.active) return { ok: false, reason: "not_found" };
  if (row.is_default) return { ok: false, reason: "is_main" };
  const { error } = await supabaseAdmin()
    .from("seller_warehouses")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("seller_id", sellerId);
  if (error) throw error;
  return { ok: true };
}

// --- Booking ------------------------------------------------------------------

export type ShipFrom = {
  /** null: no warehouses table — the plain pickup address, as before 109. */
  id: string | null;
  is_default: boolean;
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
};

/**
 * Where a parcel is to be sent from. No id: the main warehouse (or, before
 * 109, the pickup address). An id must be one of this seller's active
 * warehouses — never trusted from the request beyond that.
 */
export async function resolveShipFrom(
  sellerId: string,
  warehouseId: string | null
): Promise<{ ok: true; from: ShipFrom | null } | { ok: false; message: string }> {
  if (!warehouseId) {
    const list = await listWarehouses(sellerId);
    const main = list.items.find(w => w.is_default);
    return { ok: true, from: main ? { ...main } : null };
  }
  const row = await getRow(sellerId, warehouseId);
  if (!row || !row.active) return { ok: false, message: "That warehouse is not one of yours, or was removed. Pick another." };
  return { ok: true, from: { id: row.id, is_default: row.is_default, label: row.label, line1: row.line1, city: row.city, state: row.state, pincode: row.pincode } };
}

/**
 * The Ekart alias to book a parcel from. The main warehouse uses the seller's
 * pickup alias (`ensureEkartPickup`, unchanged). Another warehouse is
 * registered with Ekart the first time a parcel leaves it, under an alias
 * naming the business and the warehouse, and linked only if nobody linked one
 * meanwhile — two registrations of one doorstep strand parcels.
 */
export async function ensureWarehousePickup(sellerId: string, from: ShipFrom | null): Promise<EnsurePickupResult> {
  if (!from || !from.id || from.is_default) return ensureEkartPickup(sellerId);
  const sb = supabaseAdmin();
  const { data: wh } = await sb.from("seller_warehouses").select("ekart_pickup_alias").eq("id", from.id).maybeSingle();
  const existing = (wh as { ekart_pickup_alias: string | null } | null)?.ekart_pickup_alias;
  if (existing) return { ok: true, alias: existing };

  const [{ data: seller }, { data: app }] = await Promise.all([
    sb.from("sellers").select("user_id, business_name, courier_name, seller_code, contact_phone").eq("user_id", sellerId).maybeSingle(),
    sb.from("seller_applications").select("contact_phone").eq("user_id", sellerId).order("created_at", { ascending: false }).limit(1).maybeSingle()
  ]);
  const s = seller as { user_id: string; business_name: string; courier_name: string | null; seller_code: string | null; contact_phone: string | null } | null;
  if (!s) return { ok: false, reason: "no_pickup_address", message: "No seller record." };
  const built = buildPickupAddress(
    {
      seller_id: s.user_id,
      seller_code: s.seller_code,
      business_name: s.business_name,
      // The alias is the only label Ekart's dashboard shows: name the warehouse too.
      courier_name: `${s.courier_name?.trim() || s.business_name} ${from.label}`,
      line1: from.line1,
      city: from.city,
      state: from.state,
      pincode: from.pincode,
      phone: s.contact_phone ?? (app as { contact_phone: string | null } | null)?.contact_phone ?? null
    },
    Date.now()
  );
  if (!built.ok) {
    return { ok: false, reason: "no_pickup_address", message: `The warehouse "${from.label}" is missing: ${built.missing.join(", ")}.` };
  }
  const res = await addAddress(built.address);
  if (!res.ok) return res;
  const { data: linked } = await sb
    .from("seller_warehouses")
    .update({ ekart_pickup_alias: res.data.alias, ekart_pickup_synced_at: new Date().toISOString() })
    .eq("id", from.id)
    .is("ekart_pickup_alias", null)
    .select("ekart_pickup_alias")
    .maybeSingle();
  if (linked) return { ok: true, alias: res.data.alias };
  const { data: current } = await sb.from("seller_warehouses").select("ekart_pickup_alias").eq("id", from.id).maybeSingle();
  return { ok: true, alias: (current as { ekart_pickup_alias: string | null } | null)?.ekart_pickup_alias ?? res.data.alias };
}
