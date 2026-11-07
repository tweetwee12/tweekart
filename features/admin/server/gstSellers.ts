import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";
import { gstRegisterVerdict, type GstRegisterRecord } from "@/lib/gst/register";

/**
 * Every seller's GST standing in one place: GSTIN, what the public register
 * last said about it, regular / composition / unregistered, enrolment number,
 * and where they may sell to.
 *
 * Reads only. The register is read from the `gstin_lookups` cache (migration
 * 101) — rendering this page never spends a lookup credit. Re-checking is the
 * admin's explicit act, one GSTIN per press, through the existing
 * /api/admin/sellers/gstin-check route.
 *
 * Joined in TypeScript, never embedded: `sellers`, `user_profiles` and
 * `seller_applications` have no declared foreign keys, and an embed across
 * them fails with PGRST200 and returns no rows at all (see CLAUDE.md).
 */

export type SellerGstType = "regular" | "composition" | "unregistered" | "unchecked";

export type SellerGstFlag =
  | "register_inactive"
  | "register_not_found"
  | "not_checked"
  | "stale_check"
  | "no_enrolment"
  | "state_mismatch"
  | "warehouse_out_of_state"
  | "shared_gstin";

export type SellerGstRow = {
  seller_id: string;
  business_name: string;
  seller_code: string | null;
  /** user_profiles.status: active | suspended | pending. */
  account_status: string;
  gstin: string | null;
  gstin_state_code: string | null;
  gstin_state: string | null;
  pickup_state: string | null;
  pickup_state_code: string | null;
  enrolment_id: string | null;
  type: SellerGstType;
  register: {
    found: boolean;
    status: string | null;
    legal_name: string | null;
    trade_name: string | null;
    taxpayer_type: string | null;
    cancellation_date: string | null;
    checked_at: string;
  } | null;
  /** Proved through GSTN's OTP handshake (migration 070). */
  otp_verified: boolean;
  /** May deliver only within their own state (no GSTIN, or composition). */
  own_state_only: boolean;
  flags: SellerGstFlag[];
  /** Other seller accounts carrying the same GSTIN. */
  shared_with: string[];
  /** Active warehouses (migration 109), main first; empty before 109. */
  warehouses: { label: string; city: string; state: string; state_code: string | null; pincode: string; is_default: boolean }[];
};

/** A register answer older than this is shown as stale. */
export const STALE_CHECK_DAYS = 30;

export const FLAG_LABEL: Record<SellerGstFlag, string> = {
  register_inactive: "Cancelled or suspended on the GST register",
  register_not_found: "Not on the GST register",
  not_checked: "GSTIN never checked against the register",
  stale_check: `Register last checked over ${STALE_CHECK_DAYS} days ago`,
  no_enrolment: "No GSTIN and no GST enrolment number",
  state_mismatch: "Pickup address is in a different state from the GSTIN",
  warehouse_out_of_state: "A warehouse is in a different state from the GSTIN",
  shared_gstin: "Same GSTIN as another seller account"
};

type SellerBase = {
  user_id: string;
  business_name: string;
  seller_code: string | null;
  gst_number: string | null;
  pickup_state: string | null;
};

/**
 * Each seller's GSTIN — `sellers.gst_number`, else the approved application's
 * (the same fallback as `seller_gstin()` in SQL) — and enrolment number.
 * Pass ids to limit it; omit for every seller.
 */
export async function sellerGstIdentities(ids?: string[]): Promise<
  Map<string, SellerBase & { gstin: string | null; enrolment_id: string | null }>
> {
  const sb = supabaseAdmin();
  const out = new Map<string, SellerBase & { gstin: string | null; enrolment_id: string | null }>();
  if (ids && ids.length === 0) return out;

  const sellers: SellerBase[] = [];
  const enrolment = new Map<string, string | null>();
  const appGstin = new Map<string, string>();
  const chunks = ids ? chunk(ids, 300) : [null];
  for (const part of chunks) {
    let sq = sb.from("sellers").select("user_id, business_name, seller_code, gst_number, pickup_state");
    let eq = sb.from("sellers").select("user_id, gst_enrolment_id");
    let aq = sb
      .from("seller_applications")
      .select("user_id, gst_number, reviewed_at")
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false });
    if (part) {
      sq = sq.in("user_id", part);
      eq = eq.in("user_id", part);
      aq = aq.in("user_id", part);
    }
    const [{ data: s, error }, { data: e, error: enrolErr }, { data: a, error: appErr }] = await Promise.all([sq, eq, aq]);
    if (error) throw error;
    if (appErr) throw appErr;
    sellers.push(...((s ?? []) as SellerBase[]));
    // Separate read: a database without migration 102 has no such column, and
    // that should cost the enrolment number, not the page.
    if (!enrolErr) {
      for (const r of (e ?? []) as { user_id: string; gst_enrolment_id: string | null }[]) {
        enrolment.set(r.user_id, r.gst_enrolment_id);
      }
    }
    for (const r of (a ?? []) as { user_id: string; gst_number: string | null }[]) {
      const g = r.gst_number?.trim().toUpperCase();
      if (g && !appGstin.has(r.user_id)) appGstin.set(r.user_id, g);
    }
  }
  for (const s of sellers) {
    out.set(s.user_id, {
      ...s,
      gstin: s.gst_number?.trim().toUpperCase() || appGstin.get(s.user_id) || null,
      enrolment_id: enrolment.get(s.user_id) ?? null
    });
  }
  return out;
}

export async function getSellerGstRegister(now = new Date()): Promise<SellerGstRow[]> {
  const sb = supabaseAdmin();
  const identities = await sellerGstIdentities();
  const ids = [...identities.keys()];
  const gstins = [...new Set([...identities.values()].map(s => s.gstin).filter((g): g is string => !!g))];

  const profiles = new Map<string, string>();
  const lookups = new Map<string, GstRegisterRecord>();
  const verified = new Map<string, string>();
  for (const part of chunk(ids, 300)) {
    const [{ data: p, error: pErr }, { data: v, error: vErr }] = await Promise.all([
      sb.from("user_profiles").select("user_id, status").in("user_id", part),
      sb.from("gst_verifications").select("user_id, gstin").in("user_id", part)
    ]);
    if (pErr) throw pErr;
    if (vErr) throw vErr;
    for (const r of (p ?? []) as { user_id: string; status: string | null }[]) profiles.set(r.user_id, r.status ?? "active");
    for (const r of (v ?? []) as { user_id: string; gstin: string }[]) verified.set(r.user_id, r.gstin);
  }
  for (const part of chunk(gstins, 300)) {
    const { data, error } = await sb
      .from("gstin_lookups")
      .select("gstin, found, legal_name, trade_name, status, taxpayer_type, constitution, registration_date, cancellation_date, state_code, address, pincode, block_status, checked_at")
      .in("gstin", part);
    // Not fatal: every GSTIN then reads "not checked", which is the truth as
    // far as this page can tell, and the check buttons still work.
    if (error) {
      console.error("[gst-sellers] gstin_lookups read failed:", error.message);
      break;
    }
    for (const r of (data ?? []) as GstRegisterRecord[]) lookups.set(r.gstin, r);
  }

  // Warehouses (109): tolerant — before the migration every seller has none.
  const warehousesBy = new Map<string, SellerGstRow["warehouses"]>();
  for (const part of chunk(ids, 300)) {
    const { data, error } = await sb
      .from("seller_warehouses")
      .select("seller_id, label, city, state, pincode, is_default")
      .in("seller_id", part)
      .eq("active", true)
      .order("is_default", { ascending: false })
      .order("created_at");
    if (error) break;
    for (const w of (data ?? []) as { seller_id: string; label: string; city: string; state: string; pincode: string; is_default: boolean }[]) {
      const list = warehousesBy.get(w.seller_id) ?? [];
      list.push({ label: w.label, city: w.city, state: w.state, state_code: stateCodeFromName(w.state), pincode: w.pincode, is_default: w.is_default });
      warehousesBy.set(w.seller_id, list);
    }
  }

  const byGstin = new Map<string, string[]>();
  for (const s of identities.values()) {
    if (!s.gstin) continue;
    byGstin.set(s.gstin, [...(byGstin.get(s.gstin) ?? []), s.user_id]);
  }

  const staleBefore = now.getTime() - STALE_CHECK_DAYS * 24 * 60 * 60 * 1000;
  const rows: SellerGstRow[] = [];
  for (const s of identities.values()) {
    const record = s.gstin ? lookups.get(s.gstin) ?? null : null;
    const composition = !!record?.found && /composition/i.test(record.taxpayer_type ?? "");
    const type: SellerGstType = !s.gstin ? "unregistered" : !record ? "unchecked" : composition ? "composition" : "regular";
    const gstinState = s.gstin ? record?.state_code?.padStart(2, "0") || s.gstin.slice(0, 2) : null;
    const pickupCode = stateCodeFromName(s.pickup_state);

    const flags: SellerGstFlag[] = [];
    if (s.gstin && !record) flags.push("not_checked");
    if (record) {
      const verdict = gstRegisterVerdict(record);
      if (verdict === "inactive") flags.push("register_inactive");
      if (verdict === "not_found") flags.push("register_not_found");
      if (new Date(record.checked_at).getTime() < staleBefore) flags.push("stale_check");
    }
    if (!s.gstin && !s.enrolment_id) flags.push("no_enrolment");
    if (gstinState && pickupCode && gstinState !== pickupCode) flags.push("state_mismatch");
    const warehouses = warehousesBy.get(s.user_id) ?? [];
    if (gstinState && warehouses.some(w => !w.is_default && w.state_code && w.state_code !== gstinState)) {
      flags.push("warehouse_out_of_state");
    }
    const shared = s.gstin ? (byGstin.get(s.gstin) ?? []).filter(id => id !== s.user_id) : [];
    if (shared.length) flags.push("shared_gstin");

    rows.push({
      seller_id: s.user_id,
      business_name: s.business_name,
      seller_code: s.seller_code,
      account_status: profiles.get(s.user_id) ?? "active",
      gstin: s.gstin,
      gstin_state_code: gstinState,
      gstin_state: stateNameFromCode(gstinState),
      pickup_state: s.pickup_state,
      pickup_state_code: pickupCode,
      enrolment_id: s.enrolment_id,
      type,
      register: record
        ? {
            found: record.found,
            status: record.status,
            legal_name: record.legal_name,
            trade_name: record.trade_name,
            taxpayer_type: record.taxpayer_type,
            cancellation_date: record.cancellation_date,
            checked_at: record.checked_at
          }
        : null,
      otp_verified: !!s.gstin && verified.get(s.user_id) === s.gstin,
      own_state_only: !s.gstin || composition,
      flags,
      shared_with: shared.map(id => identities.get(id)?.business_name ?? id),
      warehouses
    });
  }

  // Problems first, then by name: the page is a work queue before it is a list.
  const weight = (r: SellerGstRow) =>
    (r.flags.includes("register_inactive") || r.flags.includes("register_not_found") ? 100 : 0) +
    (r.flags.includes("shared_gstin") ? 50 : 0) +
    (r.flags.includes("no_enrolment") ? 20 : 0) +
    (r.flags.includes("not_checked") ? 10 : 0) +
    (r.flags.includes("state_mismatch") || r.flags.includes("warehouse_out_of_state") ? 5 : 0);
  return rows.sort((a, b) => weight(b) - weight(a) || a.business_name.localeCompare(b.business_name));
}

/** Counts for the dashboard. */
export function summariseSellerRegister(rows: SellerGstRow[]) {
  const active = rows.filter(r => r.account_status === "active");
  const count = (f: SellerGstFlag) => active.filter(r => r.flags.includes(f)).length;
  return {
    sellers: active.length,
    regular: active.filter(r => r.type === "regular").length,
    composition: active.filter(r => r.type === "composition").length,
    unregistered: active.filter(r => r.type === "unregistered").length,
    unchecked: active.filter(r => r.type === "unchecked").length,
    inactive: count("register_inactive") + count("register_not_found"),
    noEnrolment: count("no_enrolment"),
    stateMismatch: count("state_mismatch"),
    shared: count("shared_gstin"),
    stale: count("stale_check"),
    /** Distinct active sellers with at least one thing to act on (a seller can carry several flags). */
    needsLook: active.filter(r =>
      r.flags.some(f => f === "register_inactive" || f === "register_not_found" || f === "shared_gstin" || f === "no_enrolment" || f === "not_checked")
    ).length,
    /** States holding at least one active seller with a GSTIN: TCS registration is needed in each. */
    supplierStates: [...new Set(active.map(r => r.gstin_state_code).filter((c): c is string => !!c))].sort()
  };
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
