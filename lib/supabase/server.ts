import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseAdmin } from "./admin";

/**
 * Server-side Supabase client for route handlers, server components and
 * server actions: the caller's SESSION for `.auth`, the SERVICE ROLE for data.
 *
 * Why the split. This app authorises in code — every role-gated path runs a
 * require<Role>() guard and filters by the user id it returns. That only
 * protects anything if the database refuses the same queries from anyone
 * else. Querying as the user's own role could not give that: the browser holds
 * the same anon key and the same session token, and can call Supabase's REST
 * API directly, bypassing every guard. So client roles get no table access at
 * all (migration 066), and the server — the one place the guards run — reads
 * and writes with the service role.
 *
 * What that asks of callers: the database no longer filters anything for
 * you. A query must be scoped by the id a guard returned, exactly as before —
 * never by an id taken from the request.
 *
 * `.auth` stays on the cookie session, so getUser()/sign-in/sign-out work
 * unchanged. The cookie write is swallowed in a Server Component (cookie
 * mutation isn't allowed there); middleware.ts refreshes the session instead.
 */
export async function supabaseServer() {
  const cookieStore = await cookies();
  const session = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Component context — cookie writes are a no-op here.
          }
        }
      }
    }
  );
  const data = supabaseAdmin();

  // Everything but `.auth` — from(), rpc(), schema(), storage — goes to the
  // service-role client, bound to it so its methods see their own `this`.
  return new Proxy(session, {
    get(target, prop, receiver) {
      if (prop === "auth") return Reflect.get(target, prop, receiver);
      const value = Reflect.get(data, prop, data);
      return typeof value === "function" ? value.bind(data) : value;
    }
  });
}
