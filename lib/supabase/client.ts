"use client";
import { createBrowserClient } from "@supabase/ssr";

// Browser-side Supabase client. Used by client components for auth
// (sign in / sign up / sign out) — it persists the session in cookies that
// the server client and middleware can read.
export function supabaseBrowser() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
