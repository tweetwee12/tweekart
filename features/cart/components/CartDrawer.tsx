"use client";
import { useEffect } from "react";
import Link from "next/link";
import { ShoppingCart, X, ArrowRight } from "lucide-react";
import { useCart } from "../CartProvider";
import { CartLineItem } from "./CartLineItem";
import { CouponInput } from "./CouponInput";
import { OrderSummary } from "./OrderSummary";
import { rupees } from "@/lib/format";

export function CartDrawer() {
  const { cart, drawerOpen, closeDrawer, toast, loading } = useCart();

  // Lock scroll while open.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  // Close on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, closeDrawer]);

  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);

  return (
    <>
      {/* Toast (lives outside the drawer so it shows even when closed) */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-navy-800 text-white text-[13px] font-semibold px-4 py-2.5 rounded-md shadow-pop"
        >
          {toast}
        </div>
      )}

      <div
        className={`fixed inset-0 z-[100] overflow-hidden ${drawerOpen ? "pointer-events-auto" : "pointer-events-none"}`}
        aria-hidden={!drawerOpen}
      >
        <button
          type="button"
          tabIndex={drawerOpen ? 0 : -1}
          onClick={closeDrawer}
          aria-label="Close cart"
          className={`absolute inset-0 bg-[rgba(14,33,49,0.55)] transition-opacity duration-[280ms] ease-tk-out ${
            drawerOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <aside
          role="dialog"
          aria-label="Your cart"
          className={`absolute top-0 right-0 bottom-0 w-full sm:w-[460px] bg-white shadow-pop flex flex-col transition-transform duration-[280ms] ease-tk-out ${
            drawerOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <header className="px-5 py-4 flex justify-between items-center border-b border-ink-200">
            <div className="flex items-center gap-2.5">
              <ShoppingCart size={20} strokeWidth={1.75} />
              <h2 className="font-display font-extrabold text-lg">Your cart</h2>
              <span className="text-[13px] text-ink-500">
                · {itemCount} {itemCount === 1 ? "item" : "items"}
              </span>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close"
              className="p-1.5 rounded text-ink-600 hover:bg-ink-100"
            >
              <X size={20} strokeWidth={1.75} />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-5">
            {loading && cart.lines.length === 0 ? (
              <div className="py-12 text-center text-ink-500 text-sm">Loading…</div>
            ) : cart.lines.length === 0 ? (
              <div className="text-center py-16">
                <ShoppingCart
                  size={48}
                  strokeWidth={1.5}
                  className="text-ink-300 mx-auto mb-3"
                />
                <div className="font-display font-bold text-lg">Your cart is empty.</div>
                <Link
                  href="/products?condition=refurbished"
                  onClick={closeDrawer}
                  className="text-sm text-orange-600 font-semibold inline-flex items-center gap-1 mt-1.5 hover:text-orange-700"
                >
                  Browse refurbished deals
                  <ArrowRight size={14} strokeWidth={1.75} />
                </Link>
              </div>
            ) : (
              <>
                {cart.lines.map(l => (
                  <CartLineItem key={`${l.product_id}:${l.variant_id ?? ""}`} line={l} />
                ))}
                <CouponInput />
              </>
            )}
          </div>

          {cart.lines.length > 0 && (
            <footer className="px-5 py-4 border-t border-ink-200 bg-white">
              <OrderSummary s={cart.summary} />
              <div className="flex justify-between items-baseline mt-3 mb-3.5">
                <span className="font-bold text-[15px]">Total before delivery</span>
                <span
                  className="font-display font-extrabold text-success-600 text-2xl tracking-tight"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {rupees(cart.summary.total)}
                </span>
              </div>
              <Link
                href="/checkout"
                aria-disabled={!cart.can_checkout}
                onClick={e => {
                  if (!cart.can_checkout) e.preventDefault();
                  else closeDrawer();
                }}
                className={`w-full inline-flex items-center justify-center gap-2 h-13 px-5 rounded-md font-semibold text-[15px] transition-colors ${
                  cart.can_checkout
                    ? "bg-orange-500 text-white shadow-orange hover:bg-orange-600"
                    : "bg-ink-200 text-ink-500 cursor-not-allowed"
                }`}
              >
                {cart.can_checkout ? "Proceed to checkout" : "Resolve issues to checkout"}
                {cart.can_checkout && <ArrowRight size={16} strokeWidth={1.75} />}
              </Link>
            </footer>
          )}
        </aside>
      </div>
    </>
  );
}
