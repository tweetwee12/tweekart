"use client";
import Link from "next/link";
import Image from "next/image";
import { Search, Heart, User, ShoppingCart } from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";

export function TopNav() {
  const { cart, openDrawer } = useCart();
  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-ink-200 shadow-xs">
      <div className="max-w-[1280px] mx-auto px-6 h-[68px] flex items-center gap-6">
        <div className="flex-1 flex items-center">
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
        </div>

        <form action="/products" className="basis-[560px] shrink relative">
          <Search size={16} strokeWidth={1.75} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="search"
            name="q"
            placeholder="Search for laptops, phones, audio…"
            className="w-full h-11 pl-10 pr-4 rounded-pill border border-ink-200 bg-[var(--bg-page)] text-sm font-ui outline-none focus:bg-white focus:border-orange-500 transition-colors"
          />
        </form>

        <div className="flex-1 flex justify-end">
        <nav className="flex items-center gap-5 text-sm font-semibold text-ink-600">
          <Link href="/account" className="flex items-center gap-1.5 hover:text-orange-600">
            <User size={16} strokeWidth={1.75} /> Account
          </Link>
          <Link href="/wishlist" className="flex items-center gap-1.5 hover:text-orange-600">
            <Heart size={16} strokeWidth={1.75} /> Wishlist
          </Link>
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
        </nav>
        </div>
      </div>
    </header>
  );
}
