import "server-only";
import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type AuthUserLite = {
  id: string;
  email: string | null;
  last_sign_in_at: string | null;
  created_at: string;
};

// Email (and last-sign-in) live ONLY in auth.users — there is no email column
// on user_profiles — so every admin list that shows an email must hit the Auth
// admin API. Done naively, each such page pulls up to 1000 full user objects
// per request just to map a handful of user_ids → email.
//
// This caches one snapshot of auth.users for 60s and shares it across every
// admin function (returns, reviews, audit, users, b2b applications). Callers
// build whatever Map they need from the returned array.
//
// Returns a plain array, NOT a Map: unstable_cache serializes its result and a
// Map round-trips to {}. supabaseAdmin() is cookieless (env-var client, no
// session), which is required for it to run inside unstable_cache.
//
// CEILING: perPage is 1000. Past 1000 users, emails for the overflow render as
// null on every admin list. Fix that by denormalizing email into user_profiles
// or paginating — caching does not raise this ceiling.
export const getAuthUsers = unstable_cache(
  async (): Promise<AuthUserLite[]> => {
    const admin = supabaseAdmin();
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    return (data?.users ?? []).map(u => ({
      id: u.id,
      email: u.email ?? null,
      last_sign_in_at: u.last_sign_in_at ?? null,
      created_at: u.created_at
    }));
  },
  ["admin-auth-users"],
  { revalidate: 60, tags: ["auth-users"] }
);

// id → email, the projection most admin lists need.
export async function getAuthEmailMap(): Promise<Map<string, string | null>> {
  const users = await getAuthUsers();
  return new Map(users.map(u => [u.id, u.email]));
}
