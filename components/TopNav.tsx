"use client";
import Link from "next/link";
import Image from "next/image";
import { Search, Building2, Package, User, ShoppingCart, LogIn, LogOut } from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";

export function TopNav() {
  const { cart, openDrawer, isAuth } = useCart();
  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-ink-200 shadow-xs">
      <div className="max-w-[1280px] mx-auto px-6 h-[68px] flex items-center gap-6">
        <Link href="/" className="shrink-0" aria-label="Tweekart home">
          <Image
            src="/tweekart-logo.png"
            alt="Tweekart"
            width={934}
            height={190}
            priority
            className="h-8 w-auto"
          />
        </Link>

        <form action="/products" className="flex-1 max-w-[560px] relative">
          <Search size={16} strokeWidth={1.75} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="search"
            name="q"
            placeholder="Search for laptops, phones, audio…"
            className="w-full h-11 pl-10 pr-4 rounded-pill border border-ink-200 bg-[var(--bg-page)] text-sm font-ui outline-none focus:bg-white focus:border-orange-500 transition-colors"
          />
        </form>

        <nav className="flex items-center gap-5 text-sm font-semibold text-ink-600">
          <Link href="/b2b" className="flex items-center gap-1.5 hover:text-orange-600">
            <Building2 size={16} strokeWidth={1.75} /> B2B
          </Link>
          {isAuth ? (
            <>
              <Link href="/account/orders" className="flex items-center gap-1.5 hover:text-orange-600">
                <Package size={16} strokeWidth={1.75} /> Orders
              </Link>
              <Link href="/account" className="flex items-center gap-1.5 hover:text-orange-600">
                <User size={16} strokeWidth={1.75} /> Account
              </Link>
              <form action="/auth/signout" method="post">
                <button type="submit" className="flex items-center gap-1.5 hover:text-orange-600">
                  <LogOut size={16} strokeWidth={1.75} /> Logout
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="flex items-center gap-1.5 hover:text-orange-600">
              <LogIn size={16} strokeWidth={1.75} /> Login
            </Link>
          )}
          <button
            type="button"
            onClick={openDrawer}
            className="relative px-2 text-navy-800 hover:text-orange-600"
            aria-label={`Cart, ${itemCount} items`}
          >
            <ShoppingCart size={20} strokeWidth={1.75} />
            {itemCount > 0 && (
              <span className="absolute -top-1 right-0 bg-orange-500 text-white text-[10px] font-extrabold rounded-pill px-1.5 min-w-[18px] text-center">
                {itemCount}
              </span>
            )}
          </button>
          <Link
            href="/seller/onboarding"
            className="bg-orange-500 text-white px-3.5 py-2 rounded-pill text-[13px] font-bold shadow-orange hover:bg-orange-600 transition-colors"
          >
            Sell on Tweekart
          </Link>
        </nav>
      </div>
    </header>
  );
}
