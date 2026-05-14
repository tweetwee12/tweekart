import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";

export type B2BAccessDenied =
  | { ok: false; reason: "unauthenticated" }
  | { ok: false; reason: "not_b2b_role" }
  | { ok: false; reason: "not_verified" }
  | { ok: false; reason: "suspended" };

export type B2BAccess = { ok: true; userId: string } | B2BAccessDenied;

export async function requireB2BUser(): Promise<B2BAccess> {
  const userId = await getAuthUserId();
  if (!userId) return { ok: false, reason: "unauthenticated" };
  const sb = await supabaseServer();
  const { data: profile } = await sb
    .from("user_profiles")
    .select("role, status, b2b_verified")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile || profile.role !== "b2b_buyer") return { ok: false, reason: "not_b2b_role" };
  if (profile.status !== "active") return { ok: false, reason: "suspended" };
  if (!profile.b2b_verified) return { ok: false, reason: "not_verified" };
  return { ok: true, userId };
}
