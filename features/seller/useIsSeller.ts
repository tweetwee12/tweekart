"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

// Does the viewer already have a seller account? Used by the storefront header
// to drop the "Become a seller" CTA for people who are already selling.
//
// The storefront layout reads no cookies (it has to stay static / ISR — see
// CLAUDE.md), so this resolves on the client like CartProvider does: the
// session comes from the browser Supabase client, the role from `/api/me`.
// Guests never fetch. It starts `false` on purpose — the cached HTML ships the
// CTA and it only ever disappears once a seller's role comes back, never the
// other way round.
export function useIsSeller(): boolean {
  const [isSeller, setIsSeller] = useState(false);

  useEffect(() => {
    let active = true;
    // Token refreshes re-fire the listener; only look the role up once per user.
    let checkedFor: string | null = null;
    const sb = supabaseBrowser();

    // Fires immediately with the current (INITIAL_SESSION) state, then on changes.
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user?.id ?? null;
      if (!userId) {
        checkedFor = null;
        if (active) setIsSeller(false);
        return;
      }
      if (userId === checkedFor) return;
      checkedFor = userId;
      void (async () => {
        const res = await fetch("/api/me", { cache: "no-store" });
        if (!res.ok) return;
        const me = (await res.json().catch(() => null)) as { role?: string | null } | null;
        if (active) setIsSeller(me?.role === "seller");
      })();
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return isSeller;
}
