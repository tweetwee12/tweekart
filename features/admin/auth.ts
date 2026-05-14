import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";

export type AdminAccess =
  | { ok: true; userId: string }
  | { ok: false; reason: "unauthenticated" | "not_admin" };

export async function requireAdmin(): Promise<AdminAccess> {
  const userId = await getAuthUserId();
  if (!userId) return { ok: false, reason: "unauthenticated" };
  const sb = await supabaseServer();
  const { data } = await sb
    .from("user_profiles")
    .select("role, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data || data.role !== "admin" || data.status !== "active") {
    return { ok: false, reason: "not_admin" };
  }
  return { ok: true, userId };
}
