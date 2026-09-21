import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { displayNameOf } from "@/lib/display-name";

export type AdminAccess =
  | { ok: true; userId: string; displayName: string }
  | { ok: false; reason: "unauthenticated" | "not_admin" };

export async function requireAdmin(): Promise<AdminAccess> {
  const sb = await supabaseServer();
  // getUser() rather than getAuthUserId(): the same single call to Auth, except
  // the user is kept so the panel can name the person in its account card
  // without a second round-trip on every admin page.
  const { data: userData } = await sb.auth.getUser();
  const user = userData.user;
  if (!user) return { ok: false, reason: "unauthenticated" };
  const { data } = await sb
    .from("user_profiles")
    .select("role, status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data || data.role !== "admin" || data.status !== "active") {
    return { ok: false, reason: "not_admin" };
  }
  return { ok: true, userId: user.id, displayName: displayNameOf(user, "Admin") };
}
