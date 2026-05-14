import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";

export type SellerAccess =
  | { ok: true; userId: string; suspended: false }
  | { ok: true; userId: string; suspended: true }      // logged in + role=seller but suspended — show banner, block writes
  | { ok: false; reason: "unauthenticated" | "not_seller" | "pending_application" | "rejected_application" };

export async function requireSeller(): Promise<SellerAccess> {
  const userId = await getAuthUserId();
  if (!userId) return { ok: false, reason: "unauthenticated" };

  const sb = await supabaseServer();
  const { data: profile } = await sb
    .from("user_profiles")
    .select("role, status")
    .eq("user_id", userId)
    .maybeSingle();

  if (!profile) return { ok: false, reason: "not_seller" };

  if (profile.role !== "seller") {
    // Has the customer started an application?
    const { data: app } = await sb
      .from("seller_applications")
      .select("status")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (app?.status === "pending") return { ok: false, reason: "pending_application" };
    if (app?.status === "rejected") return { ok: false, reason: "rejected_application" };
    return { ok: false, reason: "not_seller" };
  }

  return { ok: true, userId, suspended: profile.status === "suspended" };
}

export async function getSellerProfile(userId: string) {
  const sb = await supabaseServer();
  const { data } = await sb.from("sellers").select("*").eq("user_id", userId).maybeSingle();
  return data as { user_id: string; business_name: string; commission_pct: number } | null;
}
