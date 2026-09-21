import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-role Supabase client. Bypasses RLS, and since migration 066 it is
// the only role with table access at all — supabaseServer() routes its data
// calls here too. Only use it behind a require*() guard (or for data that is
// genuinely public), and never let it reach the browser.
//
// One instance per server process: it carries no session (persistSession is
// off), so there is nothing per-request to keep apart, and it is cookieless,
// which keeps it usable inside unstable_cache.
function create() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}

let _client: ReturnType<typeof create> | null = null;

export function supabaseAdmin() {
  _client ??= create();
  return _client;
}
