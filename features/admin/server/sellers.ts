import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Sellers -----------------------------------------------------

export async function listAdminSellers() {
  const sb = await supabaseServer();
  // Hydrate user_profiles separately — sellers.user_id has no declared FK
  // to user_profiles.user_id, so PostgREST embedding returns PGRST200.
  const { data: sellers, error } = await sb
    .from("sellers")
    .select("user_id, business_name, commission_pct")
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
    .select("id, user_id, business_name, contact_phone, contact_email, gst_number, pan_number, pickup_address, reason, status, rejection_reason, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}
