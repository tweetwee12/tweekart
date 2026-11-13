import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";
import { lookupPincode } from "@/lib/pincodeLookup";

/**
 * Where a seller may sell to, under GST law.
 *
 * A seller with no GSTIN (Notification 37/2023-CT) and a composition taxpayer
 * (36/2023-CT) may supply goods through an e-commerce operator only WITHIN
 * their own state, and the operator "shall not allow" an inter-State supply by
 * them. Everyone else — a regular GSTIN holder — may sell anywhere.
 *
 * Their state is the GSTIN's (its first two digits) when they have one, else
 * the state of their pickup address — where an unregistered seller trades from.
 * Composition status comes from the GST register cache (migration 101) only:
 * it is never fetched here, so checkout cannot spend lookup credits. A GSTIN
 * nobody has looked up yet is treated as regular until an admin checks it.
 */
export type SellerSupplyScope = {
  seller_id: string;
  gstin: string | null;
  composition: boolean;
  /** Two-digit GST state code, or null when it cannot be told. */
  state_code: string | null;
  state_name: string | null;
  /** True: may deliver only to addresses in state_code. */
  own_state_only: boolean;
};

export async function getSellerSupplyScopes(sellerIds: string[]): Promise<Map<string, SellerSupplyScope>> {
  const out = new Map<string, SellerSupplyScope>();
  const ids = [...new Set(sellerIds.filter(Boolean))];
  if (ids.length === 0) return out;
  const sb = supabaseAdmin();

  const [{ data: sellers, error }, { data: apps }] = await Promise.all([
    sb.from("sellers").select("user_id, gst_number, pickup_state").in("user_id", ids),
    // 061's backfill left sellers.gst_number NULL for sellers who never edited
    // their details; their GSTIN is on the approved application (seller_gstin()).
    sb
      .from("seller_applications")
      .select("user_id, gst_number, reviewed_at")
      .in("user_id", ids)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
  ]);
  if (error) throw error;

  const appGstin = new Map<string, string>();
  for (const a of (apps ?? []) as { user_id: string; gst_number: string | null }[]) {
    const g = a.gst_number?.trim().toUpperCase();
    if (g && !appGstin.has(a.user_id)) appGstin.set(a.user_id, g);
  }

  const rows = (sellers ?? []) as { user_id: string; gst_number: string | null; pickup_state: string | null }[];
  const gstinOf = new Map<string, string | null>();
  for (const s of rows) gstinOf.set(s.user_id, s.gst_number?.trim().toUpperCase() || appGstin.get(s.user_id) || null);

  const gstins = [...new Set([...gstinOf.values()].filter((g): g is string => !!g))];
  const composition = new Set<string>();
  if (gstins.length) {
    const { data: lookups, error: lookupErr } = await sb
      .from("gstin_lookups")
      .select("gstin, taxpayer_type")
      .in("gstin", gstins);
    // Not fatal: without the cache every GSTIN is treated as regular.
    if (lookupErr) console.error("[supply-scope] gstin_lookups read failed:", lookupErr.message);
    for (const l of (lookups ?? []) as { gstin: string; taxpayer_type: string | null }[]) {
      if (/composition/i.test(l.taxpayer_type ?? "")) composition.add(l.gstin);
    }
  }

  for (const s of rows) {
    const gstin = gstinOf.get(s.user_id) ?? null;
    const state_code = gstin ? gstin.slice(0, 2) : stateCodeFromName(s.pickup_state);
    const isComposition = !!gstin && composition.has(gstin);
    out.set(s.user_id, {
      seller_id: s.user_id,
      gstin,
      composition: isComposition,
      state_code,
      state_name: stateNameFromCode(state_code) ?? s.pickup_state ?? null,
      own_state_only: !gstin || isComposition
    });
  }
  return out;
}

/** Longest the product page waits on India Post before it stops asking. */
const PINCODE_STATE_TIMEOUT_MS = 3_000;

/**
 * The product page's pincode check, for a seller who may sell only within
 * their own state: is this pincode in another state? Checkout refuses that sale
 * (intrastateViolations) — this says so before the buyer gets there.
 *
 * The pincode's state comes from India Post, the same lookup that saves an
 * address's state (lib/address-state.ts), so the two cannot disagree. Like
 * checkout, only a definite mismatch counts: a regular seller, an unknown
 * seller state, an unknown pincode, India Post slow or down, or our own read
 * failing all answer null (allowed) — checkout still enforces the rule on the
 * saved address.
 */
export async function ownStateRefusalForPincode(
  sellerId: string | null,
  pincode: string
): Promise<{ seller_state: string | null } | null> {
  if (!sellerId) return null;
  try {
    const scope = (await getSellerSupplyScopes([sellerId])).get(sellerId);
    if (!scope?.own_state_only || !scope.state_code) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const looked = await Promise.race([
      lookupPincode(pincode),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), PINCODE_STATE_TIMEOUT_MS);
      })
    ]).finally(() => clearTimeout(timer));
    if (!looked?.ok) return null;
    const buyerCode = stateCodeFromName(looked.state);
    if (!buyerCode || buyerCode === scope.state_code) return null;
    return { seller_state: scope.state_name };
  } catch (e) {
    console.error("[supply-scope] own-state pincode check failed; allowing:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type IntrastateViolation = { product_id: string; seller_id: string; seller_state: string | null };

/**
 * The products in a basket that may not be delivered to `deliveryState`.
 *
 * Only a definite mismatch counts. An address state we cannot map (addresses
 * are free text — "W", a city name) or a seller whose state is unknown is let
 * through and logged: refusing on a guess would block a lawful same-state sale.
 */
export async function intrastateViolations(
  productIds: string[],
  deliveryState: string | null | undefined
): Promise<IntrastateViolation[]> {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (ids.length === 0) return [];
  const buyerCode = stateCodeFromName(deliveryState ?? null);
  if (!buyerCode) return [];

  const { data: products, error } = await supabaseAdmin().from("products").select("id, seller_id").in("id", ids);
  if (error) throw error;
  const sellerOf = new Map<string, string>();
  for (const p of (products ?? []) as { id: string; seller_id: string | null }[]) {
    if (p.seller_id) sellerOf.set(p.id, p.seller_id);
  }
  const scopes = await getSellerSupplyScopes([...sellerOf.values()]);

  const out: IntrastateViolation[] = [];
  for (const id of ids) {
    const sellerId = sellerOf.get(id);
    const scope = sellerId ? scopes.get(sellerId) : undefined;
    if (!sellerId || !scope?.own_state_only) continue;
    if (!scope.state_code) {
      console.warn("[supply-scope] own-state-only seller %s has no known state; allowing", sellerId);
      continue;
    }
    if (scope.state_code !== buyerCode) out.push({ product_id: id, seller_id: sellerId, seller_state: scope.state_name });
  }
  return out;
}
