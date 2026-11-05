import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";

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
