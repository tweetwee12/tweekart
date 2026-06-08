import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// ----------- B2B applications -------------------------------------------

export type B2BApplicationRow = {
  user_id: string;
  email: string | null;
  status: "pending" | "verified";
  applied_at: string;
  verified_at: string | null;
};

export async function listB2BApplications(
  status: "pending" | "verified" | "all" = "pending"
): Promise<B2BApplicationRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("user_profiles")
    .select("user_id, b2b_verified, created_at")
    .eq("role", "b2b_buyer")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status === "pending") q = q.eq("b2b_verified", false);
  else if (status === "verified") q = q.eq("b2b_verified", true);
  const { data, error } = await q;
  if (error) throw error;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const authById = new Map(
    (authPage?.users ?? []).map(u => [u.id, { email: u.email ?? null, created_at: u.created_at }])
  );

  return (data ?? []).map(p => ({
    user_id: p.user_id,
    email: authById.get(p.user_id)?.email ?? null,
    status: p.b2b_verified ? "verified" : "pending",
    applied_at: p.created_at,
    verified_at: null
  }));
}
