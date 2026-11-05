import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getCachedGstinRecords } from "@/features/seller/gstin-register";

// ----------- Sellers -----------------------------------------------------

export async function listAdminSellers() {
  const sb = await supabaseServer();
  // Hydrate user_profiles separately — sellers.user_id has no declared FK
  // to user_profiles.user_id, so PostgREST embedding returns PGRST200.
  const { data: sellers, error } = await sb
    .from("sellers")
    .select(
      "user_id, business_name, commission_pct, pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias, courier_name"
    )
    .order("business_name", { ascending: true });
  if (error) throw error;
  const rows = sellers ?? [];
  if (rows.length === 0) return [];

  const userIds = rows.map(s => s.user_id as string);
  const { data: profiles } = await sb
    .from("user_profiles")
    .select("user_id, role, status")
    .in("user_id", userIds);
  const profileMap = new Map((profiles ?? []).map(p => [p.user_id, p]));

  return rows.map(s => ({
    ...s,
    profile: (profileMap.get(s.user_id as string) ?? null) as
      | { user_id: string; role: string; status: string }
      | null
  }));
}

// Next sequential seller_code ('TK001', 'TK002', …), used when a seller
// application is approved (see the applications decide route). Scans all
// existing codes rather than ordering by seller_code text — text order
// breaks once codes cross a digit boundary (e.g. 'TK1000' < 'TK999').
export async function generateNextSellerCode(): Promise<string> {
  const sb = await supabaseServer();
  const { data } = await sb.from("sellers").select("seller_code").not("seller_code", "is", null);
  const max = (data ?? []).reduce((m, r) => {
    const match = /^TK(\d+)$/.exec(r.seller_code as string);
    return match ? Math.max(m, parseInt(match[1], 10)) : m;
  }, 0);
  return `TK${String(max + 1).padStart(3, "0")}`;
}

export async function listSellerApplications(status: "pending" | "approved" | "rejected" | "all") {
  const sb = await supabaseServer();
  let q = sb
    .from("seller_applications")
    .select("id, user_id, business_name, contact_phone, alternate_phone, contact_email, gst_number, gst_enrolment_id, pan_number, pickup_address, reason, agreement_version, agreement_accepted_at, gst_verified_at, status, rejection_reason, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  const apps = data ?? [];
  // What the GST register said about each GSTIN (migration 101), from the
  // cache only — rendering the review list must never spend lookup credits.
  // An application with no stored record shows "Not checked" and a button.
  const register = await getCachedGstinRecords(apps.map(a => a.gst_number as string | null).filter((g): g is string => !!g));
  return apps.map(a => ({
    ...a,
    gst_register: a.gst_number ? (register.get(String(a.gst_number).trim().toUpperCase()) ?? null) : null
  }));
}

// ----------- Seller profile change requests (migration 061) --------------

/**
 * Seller-submitted edits to business name / phone / GSTIN / PAN awaiting
 * verification.
 *
 * `previous` is the snapshot the seller's record held when they submitted, so
 * the admin reviews a before → after even if something else moved the live
 * record since. seller_code is joined in because it is how the ops team
 * actually refers to a seller.
 */
export type AdminSellerProfileChange = {
  id: string;
  user_id: string;
  business_name: string;
  contact_phone: string;
  gst_number: string | null;
  pan_number: string;
  previous: { business_name?: string; contact_phone?: string | null; gst_number?: string | null; pan_number?: string | null };
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  seller_code: string | null;
};

export async function listSellerProfileChangeRequests(
  status: "pending" | "approved" | "rejected" | "all"
): Promise<AdminSellerProfileChange[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("seller_profile_change_requests")
    .select("id, user_id, business_name, contact_phone, gst_number, pan_number, previous, status, rejection_reason, created_at, reviewed_at")
    .order("created_at", { ascending: false });
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Omit<AdminSellerProfileChange, "seller_code">[];
  if (rows.length === 0) return [];

  // sellers.user_id carries no declared FK to these rows, so the code is
  // hydrated separately rather than embedded (same reason as listAdminSellers).
  const { data: sellers } = await sb
    .from("sellers")
    .select("user_id, seller_code")
    .in("user_id", rows.map(r => r.user_id));
  const codes = new Map((sellers ?? []).map(s => [s.user_id as string, (s.seller_code as string | null) ?? null]));

  return rows.map(r => ({ ...r, seller_code: codes.get(r.user_id) ?? null }));
}
