"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type Ctx = {
  ids: Set<string>;
  toggle: (productId: string) => Promise<void>;
  isAuth: boolean;
};

const WishlistContext = createContext<Ctx | null>(null);

export function WishlistProvider({ isAuth: isAuthProp, children }: { isAuth?: boolean; children: React.ReactNode }) {
  // See CartProvider: gated layouts pass isAuth; the storefront omits it so its
  // layout stays static/ISR, and auth is resolved client-side here.
  const [resolvedAuth, setResolvedAuth] = useState(isAuthProp ?? false);
  const isAuth = isAuthProp ?? resolvedAuth;

  useEffect(() => {
    if (isAuthProp !== undefined) return;
    const sb = supabaseBrowser();
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      setResolvedAuth(!!session?.user);
    });
    return () => sub.subscription.unsubscribe();
  }, [isAuthProp]);

  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuth) {
      setIds(new Set());
      return;
    }
    void (async () => {
      const r = await fetch("/api/wishlist", { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      setIds(new Set(data.ids ?? []));
    })();
  }, [isAuth]);

  const toggle = useCallback(
    async (productId: string) => {
      if (!isAuth) {
        // Guests can't persist a wishlist — fall back to redirecting to /login on the button.
        return;
      }
      // Optimistic flip; rollback on failure.
      const wasIn = ids.has(productId);
      setIds(prev => {
        const next = new Set(prev);
        if (wasIn) next.delete(productId);
        else next.add(productId);
        return next;
      });
      const res = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId })
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) {
        setIds(prev => {
          const next = new Set(prev);
          if (wasIn) next.add(productId);
          else next.delete(productId);
          return next;
        });
      } else {
        setIds(prev => {
          const next = new Set(prev);
          if (data.in_wishlist) next.add(productId);
          else next.delete(productId);
          return next;
        });
      }
    },
    [ids, isAuth]
  );

  return <WishlistContext.Provider value={{ ids, toggle, isAuth }}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error("useWishlist must be inside WishlistProvider");
  return ctx;
}
