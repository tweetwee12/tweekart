import "server-only";
import { createClient } from "@supabase/supabase-js";

// Cookieless anon Supabase client for PUBLIC, cacheable reads (catalog, CMS).
//
// Reads no cookies, so unlike supabaseServer() it is safe to call inside
// `unstable_cache` (which forbids cookies()/headers()). It runs as the anon
// role, so it sees exactly what a logged-out guest sees through RLS — which is
// already how the storefront's public queries resolve for guests. Never use it
// for user-scoped, role-gated, or privileged data; use supabaseServer() /
// supabaseAdmin() for those.
let _client: ReturnType<typeof createClient> | null = null;

export function supabasePublic() {
  if (_client) return _client;
  _client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
  return _client;
}
