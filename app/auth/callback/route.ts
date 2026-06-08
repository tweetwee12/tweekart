import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// OAuth (PKCE) redirect target. Supabase sends the user back here with a
// `?code=` after they authenticate with Google. We exchange that code for a
// session — this is a Route Handler, so supabaseServer()'s cookie writes
// actually persist (unlike in a Server Component). Then we bounce to `next`.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");

  // Open-redirect guard: only same-origin relative paths are allowed.
  const rawNext = url.searchParams.get("next") || "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  // Behind Vercel's proxy the request origin is internal; prefer the
  // forwarded host so the redirect lands on the public URL.
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocal = process.env.NODE_ENV === "development";
  const base = !isLocal && forwardedHost ? `https://${forwardedHost}` : url.origin;

  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      // Hand off to a client page that merges the guest cart (localStorage,
      // invisible here) before forwarding to `next`.
      return NextResponse.redirect(`${base}/auth/complete?next=${encodeURIComponent(next)}`);
    }
  }

  // No code, or the exchange failed — send them back to the login page.
  return NextResponse.redirect(`${base}/login?error=oauth`);
}
