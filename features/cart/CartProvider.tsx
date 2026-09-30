"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  addGuestQty,
  clearGuestLines,
  readGuestCoupon,
  readGuestLines,
  setGuestQty,
  writeGuestCoupon,
  writeGuestLines
} from "./guestStore";
import { supabaseBrowser } from "@/lib/supabase/client";
import { recordCartAdd } from "@/lib/recent-activity";
import type { Cart } from "./types";

const EMPTY_CART: Cart = {
  lines: [],
  coupon: null,
  summary: { subtotal: 0, savings: 0, discount: 0, delivery: 0, delivery_at_checkout: true, total: 0 },
  can_checkout: false
};

type CartContextValue = {
  cart: Cart;
  loading: boolean;
  isAuth: boolean;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  add: (productId: string, qty?: number, variantId?: string | null) => Promise<void>;
  updateQty: (productId: string, qty: number, variantId?: string | null) => Promise<void>;
  remove: (productId: string, variantId?: string | null) => Promise<void>;
  clear: () => Promise<void>;
  refresh: () => Promise<void>;
  applyCoupon: (code: string) => Promise<{ ok: boolean; message?: string }>;
  removeCoupon: () => Promise<void>;
  toast: string | null;
};

const CartContext = createContext<CartContextValue | null>(null);

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return res.json();
}

async function validateGuestCart(lines: { product_id: string; variant_id: string | null; qty: number }[]): Promise<Cart> {
  return postJson<Cart>("/api/cart/validate", { lines, applied_code: readGuestCoupon() });
}

type ApiResponse = { ok: true; cart: Cart } | { ok: false; reason: string; available?: number };

export function CartProvider({ children, isAuth: isAuthProp }: { children: React.ReactNode; isAuth?: boolean }) {
  // Role-gated layouts pass isAuth explicitly (they already render dynamically).
  // The public storefront omits it so its layout reads no cookies and can stay
  // static / ISR-cached at the edge; we resolve auth on the client instead.
  const [resolvedAuth, setResolvedAuth] = useState(isAuthProp ?? false);
  const isAuth = isAuthProp ?? resolvedAuth;

  useEffect(() => {
    if (isAuthProp !== undefined) return;
    const sb = supabaseBrowser();
    // Fires immediately with the current (INITIAL_SESSION) state, then on changes.
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      setResolvedAuth(!!session?.user);
    });
    return () => sub.subscription.unsubscribe();
  }, [isAuthProp]);

  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Show transient toasts (e.g. product deleted, qty capped).
  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  // Detect deleted lines between renders so we can toast + drop them locally.
  const reconcileDeleted = useCallback(
    (next: Cart) => {
      const deleted = next.lines.filter(l => l.issues.some(i => i.kind === "deleted"));
      if (deleted.length === 0) return next;
      flash(`${deleted.length} item${deleted.length === 1 ? "" : "s"} no longer available — removed from cart`);
      // For guest, mutate localStorage to drop ghost lines.
      if (!isAuth) {
        const remaining = next.lines
          .filter(l => !l.issues.some(i => i.kind === "deleted"))
          .map(l => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty }));
        writeGuestLines(remaining);
      }
      return { ...next, lines: next.lines.filter(l => !l.issues.some(i => i.kind === "deleted")) };
    },
    [flash, isAuth]
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      if (isAuth) {
        const res = await fetch("/api/cart", { cache: "no-store" });
        const data = (await res.json()) as Cart;
        setCart(reconcileDeleted(data));
      } else {
        const lines = readGuestLines();
        const data = await validateGuestCart(lines);
        setCart(reconcileDeleted(data));
      }
    } finally {
      setLoading(false);
    }
  }, [isAuth, reconcileDeleted]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Cross-tab guest sync.
  useEffect(() => {
    if (isAuth) return;
    const handler = () => void refresh();
    window.addEventListener("tweekart_cart_changed", handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener("tweekart_cart_changed", handler);
      window.removeEventListener("storage", handler);
    };
  }, [isAuth, refresh]);

  const add = useCallback(
    async (productId: string, qty = 1, variantId: string | null = null) => {
      // On-device only, for the personalised homepage grid (092).
      recordCartAdd(productId);
      if (!isAuth) {
        addGuestQty(productId, qty, variantId);
        const lines = readGuestLines();
        const data = await validateGuestCart(lines);
        setCart(reconcileDeleted(data));
        setDrawerOpen(true);
        return;
      }
      const res = await postJson<ApiResponse>("/api/cart/add", { product_id: productId, variant_id: variantId, qty });
      if (res.ok) {
        setCart(reconcileDeleted(res.cart));
        setDrawerOpen(true);
      } else if (res.reason === "qty_capped") {
        flash(`Only ${res.available} available — qty capped`);
        await refresh();
      } else if (res.reason === "out_of_stock") {
        flash("This product is out of stock");
      } else if (res.reason === "unavailable") {
        flash("This product is no longer available");
      } else {
        flash("Couldn't add to cart");
      }
    },
    [isAuth, refresh, reconcileDeleted, flash]
  );

  const updateQty = useCallback(
    async (productId: string, qty: number, variantId: string | null = null) => {
      if (!isAuth) {
        setGuestQty(productId, qty, variantId);
        const lines = readGuestLines();
        const data = await validateGuestCart(lines);
        setCart(reconcileDeleted(data));
        return;
      }
      const res = await postJson<ApiResponse>("/api/cart/update", { product_id: productId, variant_id: variantId, qty });
      if (res.ok) setCart(reconcileDeleted(res.cart));
      else if (res.reason === "qty_capped") {
        flash(`Only ${res.available} available`);
        await refresh();
      } else {
        await refresh();
      }
    },
    [isAuth, refresh, reconcileDeleted, flash]
  );

  const remove = useCallback(
    async (productId: string, variantId: string | null = null) => {
      if (!isAuth) {
        setGuestQty(productId, 0, variantId);
        const lines = readGuestLines();
        const data = await validateGuestCart(lines);
        setCart(reconcileDeleted(data));
        return;
      }
      const res = await postJson<ApiResponse>("/api/cart/remove", { product_id: productId, variant_id: variantId });
      if (res.ok) setCart(reconcileDeleted(res.cart));
    },
    [isAuth, reconcileDeleted]
  );

  const applyCoupon = useCallback(
    async (code: string): Promise<{ ok: boolean; message?: string }> => {
      const trimmed = code.trim().toUpperCase();
      if (!trimmed) return { ok: false, message: "Enter a coupon code" };
      if (isAuth) {
        const res = await fetch("/api/cart/coupon", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: trimmed })
        });
        const json = (await res.json()) as { ok: boolean; message?: string };
        if (json.ok) await refresh();
        return json;
      }
      // Guest: validate against the current cart, persist only if it sticks.
      const subtotal = cart.summary.subtotal;
      const res = await fetch("/api/cart/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed, guest_subtotal: subtotal })
      });
      const json = (await res.json()) as { ok: boolean; message?: string };
      if (json.ok) {
        writeGuestCoupon(trimmed);
        await refresh();
      }
      return json;
    },
    [isAuth, refresh, cart.summary.subtotal]
  );

  const removeCoupon = useCallback(async () => {
    if (isAuth) {
      await fetch("/api/cart/coupon", { method: "DELETE" });
    } else {
      writeGuestCoupon(null);
    }
    await refresh();
  }, [isAuth, refresh]);

  const clear = useCallback(async () => {
    if (!isAuth) {
      clearGuestLines();
      writeGuestCoupon(null);
      setCart(EMPTY_CART);
      return;
    }
    const res = await postJson<ApiResponse>("/api/cart/clear", {});
    if (res.ok) setCart(res.cart);
  }, [isAuth]);

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      loading,
      isAuth,
      drawerOpen,
      openDrawer: () => setDrawerOpen(true),
      closeDrawer: () => setDrawerOpen(false),
      add,
      updateQty,
      remove,
      clear,
      refresh,
      applyCoupon,
      removeCoupon,
      toast
    }),
    [cart, loading, isAuth, drawerOpen, add, updateQty, remove, clear, refresh, applyCoupon, removeCoupon, toast]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
