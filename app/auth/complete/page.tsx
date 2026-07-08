"use client";
import { Suspense, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { resolvePostLoginDest } from "@/lib/auth-redirect";
import { readGuestLines, clearGuestLines } from "@/features/cart/guestStore";

// OAuth landing step. The /auth/callback route sets the session cookies but
// can't see the guest cart (it lives in localStorage, browser-only). This
// client page runs once after the redirect: it pushes any leftover guest lines
// into the DB cart, then forwards to `next`. Clearing localStorage here means
// the (store) layout's LoginCartMerge sees nothing and won't double-merge.
function Complete() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // guard React 18 strict-mode double-invoke
    ran.current = true;

    const rawNext = searchParams.get("next") || "/";
    const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

    async function finish() {
      const guest = readGuestLines();
      if (guest.length > 0) {
        try {
          await fetch("/api/cart/merge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lines: guest })
          });
          clearGuestLines();
        } catch {
          // Non-fatal — the cart can still be rebuilt from the DB.
        }
      }
      router.replace(await resolvePostLoginDest(next));
      router.refresh();
    }
    void finish();
  }, [router, searchParams]);

  return (
    <main className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-6">
      <p className="text-sm text-ink-600 font-semibold">Signing you in…</p>
    </main>
  );
}

export default function CompletePage() {
  // useSearchParams() requires a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <Complete />
    </Suspense>
  );
}
