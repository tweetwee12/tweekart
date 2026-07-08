import { supabaseBrowser } from "@/lib/supabase/client";

// Default landing per role. Customers (and anyone unmapped) fall back to the
// storefront. `/seller` has no index page — the seller landing is the
// dashboard. Keep these in sync with the route-group layouts under app/.
const ROLE_HOME: Record<string, string> = {
  admin: "/admin",
  seller: "/seller/dashboard",
  agent: "/agent",
  b2b_buyer: "/b2b"
};

// Resolve where to send a user after a successful login (client-side).
//
// An explicit deep link always wins: if `next` points at a real path (anything
// other than the default "/"), honor it — the user was heading somewhere
// specific. Otherwise the default landing is role-aware, so each role lands on
// its own panel instead of the consumer storefront.
export async function resolvePostLoginDest(next: string): Promise<string> {
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (target !== "/") return target;

  try {
    const sb = supabaseBrowser();
    const {
      data: { user }
    } = await sb.auth.getUser();
    if (!user) return "/";
    const { data } = await sb
      .from("user_profiles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();
    if (data?.role && ROLE_HOME[data.role]) return ROLE_HOME[data.role];
  } catch {
    // Fall through to the storefront on any lookup failure — never block login.
  }
  return "/";
}
