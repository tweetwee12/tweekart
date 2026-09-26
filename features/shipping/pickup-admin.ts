import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isEkartConfigured } from "@/lib/ekart";
import { buildPickupAddress } from "@/lib/shipment-booking";
import { ensureEkartPickup } from "./pickup";

/**
 * The admin view of every seller's pickup location and whether Ekart knows
 * about it yet.
 *
 * Registration itself still lives in `ensureEkartPickup` (pickup.ts) and still
 * happens lazily at first booking. What this module adds is the ability to do
 * it deliberately and in bulk, before the first parcel — so a seller's opening
 * order is not the thing that discovers their address is unusable.
 *
 * Service-role client: callers have already passed requireAdmin(), and none of
 * these columns are readable by client roles.
 */

const FIELD_LABEL: Record<string, string> = {
  address: "street address",
  city: "city",
  state: "state",
  pincode: "pincode",
  phone: "mobile number"
};

export type PickupReadiness =
  /** Ekart holds this address under `alias`; shipments can name it. */
  | { state: "synced"; alias: string; synced_at: string | null }
  /** Complete enough to register — this is what the push button acts on. */
  | { state: "ready" }
  /** Ekart would reject it; `missing` says what a human has to fix first. */
  | { state: "incomplete"; missing: string[] };

export type SellerPickupRow = {
  seller_id: string;
  seller_code: string | null;
  business_name: string;
  phone: string | null;
  gst_number: string | null;
  /** The address claimed on the application — the registered business address. */
  business_address: string | null;
  /** Where couriers actually collect (migration 064). */
  pickup_line1: string | null;
  pickup_city: string | null;
  pickup_state: string | null;
  pickup_pincode: string | null;
  readiness: PickupReadiness;
};

type SellerRow = {
  user_id: string;
  business_name: string;
  seller_code: string | null;
  contact_phone: string | null;
  gst_number: string | null;
  pickup_line1: string | null;
  pickup_city: string | null;
  pickup_state: string | null;
  pickup_pincode: string | null;
  ekart_pickup_alias: string | null;
  ekart_pickup_synced_at: string | null;
};

type AppRow = {
  user_id: string;
  contact_phone: string | null;
  gst_number: string | null;
  pickup_address: { line1?: string; city?: string; district?: string; state?: string; pincode?: string } | null;
};

function formatBusinessAddress(a: AppRow["pickup_address"]): string | null {
  if (!a) return null;
  const parts = [a.line1, a.city, a.district, [a.state, a.pincode].filter(Boolean).join(" ")];
  const joined = parts.filter(p => p && String(p).trim()).join(", ");
  return joined || null;
}

/**
 * Readiness is decided by running the very same builder the push runs
 * (`buildPickupAddress`), so "incomplete" on this page and "rejected" at push
 * time can never disagree about which field is at fault.
 */
function readinessOf(s: SellerRow, phone: string | null): PickupReadiness {
  if (s.ekart_pickup_alias) {
    return { state: "synced", alias: s.ekart_pickup_alias, synced_at: s.ekart_pickup_synced_at };
  }
  const built = buildPickupAddress(
    {
      seller_id: s.user_id,
      seller_code: s.seller_code,
      business_name: s.business_name,
      line1: s.pickup_line1,
      city: s.pickup_city,
      state: s.pickup_state,
      pincode: s.pickup_pincode,
      phone
    },
    Date.now()
  );
  return built.ok ? { state: "ready" } : { state: "incomplete", missing: built.missing.map(m => FIELD_LABEL[m]) };
}

export async function listSellerPickupLocations(): Promise<SellerPickupRow[]> {
  const sb = supabaseAdmin();
  const { data: sellers, error } = await sb
    .from("sellers")
    .select(
      "user_id, business_name, seller_code, contact_phone, gst_number, pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias, ekart_pickup_synced_at"
    )
    .order("seller_code", { ascending: true, nullsFirst: false });
  if (error) throw error;

  const rows = (sellers ?? []) as SellerRow[];
  if (rows.length === 0) return [];

  // Phone and GSTIN fall back to the application, the same way the live seller
  // identity does (features/seller/profile.ts) and the same way the push does.
  const { data: apps } = await sb
    .from("seller_applications")
    .select("user_id, contact_phone, gst_number, pickup_address")
    .in("user_id", rows.map(s => s.user_id));
  const appMap = new Map(((apps ?? []) as AppRow[]).map(a => [a.user_id, a]));

  return rows.map(s => {
    const app = appMap.get(s.user_id) ?? null;
    const phone = s.contact_phone ?? app?.contact_phone ?? null;
    return {
      seller_id: s.user_id,
      seller_code: s.seller_code,
      business_name: s.business_name,
      phone,
      gst_number: s.gst_number ?? app?.gst_number ?? null,
      business_address: formatBusinessAddress(app?.pickup_address ?? null),
      pickup_line1: s.pickup_line1,
      pickup_city: s.pickup_city,
      pickup_state: s.pickup_state,
      pickup_pincode: s.pickup_pincode,
      readiness: readinessOf(s, phone)
    };
  });
}

export type PickupPushOutcome = {
  seller_id: string;
  seller_code: string | null;
  business_name: string;
  ok: boolean;
  alias?: string;
  /** True when Ekart already held this address and nothing was sent. */
  already?: true;
  message?: string;
};

export type PickupPushSummary = {
  ok: boolean;
  /** Set when Ekart credentials are absent — nothing was attempted. */
  not_configured?: true;
  /** Newly filed with Ekart by this call. */
  registered: number;
  /** Asked for, but Ekart already had them — nothing was sent. */
  already: number;
  failed: number;
  /** Still `ready` and untouched by this call — the caller comes back for them. */
  remaining: number;
  results: PickupPushOutcome[];
};

/**
 * How many sellers one bulk call registers before handing control back.
 *
 * Each registration is a round trip to Ekart, and a serverless invocation has
 * a hard ceiling (60s on the current plan). A hundred sellers in one request
 * would be killed halfway with no record of where it stopped, so the work is
 * chunked and the client asks again until `remaining` reaches zero. Anything
 * already registered is skipped on the next pass, which is what makes
 * resuming safe.
 */
export const PICKUP_PUSH_BATCH = 15;

/**
 * Register pickup addresses with Ekart.
 *
 * With no `sellerIds`, every seller whose address is `ready` is pushed, up to
 * `limit`; already-synced sellers are skipped rather than re-registered,
 * because a second registration would mint a second alias for the same
 * doorstep and leave older shipments pointing at the stale one.
 *
 * Pushed one at a time on purpose: these are real writes to a live courier
 * account, and a burst of parallel registrations is how you end up with
 * duplicates when one of them times out and gets retried.
 */
export async function pushPickupsToEkart(
  opts: { sellerIds?: string[]; limit?: number } = {}
): Promise<PickupPushSummary> {
  const { sellerIds, limit } = opts;
  if (!isEkartConfigured()) {
    return { ok: false, not_configured: true, registered: 0, already: 0, failed: 0, remaining: 0, results: [] };
  }

  const all = await listSellerPickupLocations();
  const candidates = sellerIds?.length
    ? all.filter(r => sellerIds.includes(r.seller_id))
    : all.filter(r => r.readiness.state === "ready");
  const wanted = limit ? candidates.slice(0, limit) : candidates;
  const remaining = candidates.length - wanted.length;

  const results: PickupPushOutcome[] = [];
  for (const row of wanted) {
    const base = { seller_id: row.seller_id, seller_code: row.seller_code, business_name: row.business_name };

    if (row.readiness.state === "synced") {
      results.push({ ...base, ok: true, already: true, alias: row.readiness.alias, message: "Already registered" });
      continue;
    }
    if (row.readiness.state === "incomplete") {
      results.push({ ...base, ok: false, message: `Missing ${row.readiness.missing.join(", ")}` });
      continue;
    }

    const res = await ensureEkartPickup(row.seller_id);
    results.push(res.ok ? { ...base, ok: true, alias: res.alias } : { ...base, ok: false, message: res.message });
  }

  const failed = results.filter(r => !r.ok).length;
  return {
    ok: failed === 0,
    registered: results.filter(r => r.ok && !r.already).length,
    already: results.filter(r => r.already).length,
    failed,
    remaining,
    results
  };
}
