import { type NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

// Refreshes the Supabase auth session on every request and writes the
// rotated cookies back onto the response. Without this, Server Components
// can read a stale/expired session and `getUser()` returns null after the
// access token expires.
export async function middleware(request: NextRequest) {
  const response = NextResponse.next({ request });

  // Only pay the getUser() network round-trip when the request actually carries
  // a Supabase session. Guests (no auth-token cookie) have nothing to refresh,
  // so skip it — that's the bulk of storefront traffic and what otherwise floors
  // every page load at the auth round-trip latency. @supabase/ssr may chunk the
  // session cookie (…auth-token.0/.1), so match by prefix + substring.
  const hasSession = request.cookies
    .getAll()
    .some(c => c.name.startsWith("sb-") && c.name.includes("auth-token"));
  if (!hasSession) return response;

  return refreshSession(request);
}

async function refreshSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        }
      }
    }
  );

  // Touch the session so @supabase/ssr rotates the token when needed.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  // Run on everything except static assets and image files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"]
};
