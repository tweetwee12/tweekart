"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Search, Building2, Package, User, ShoppingCart, LogIn, LogOut,
  LayoutGrid, Store, Briefcase, BadgeDollarSign
} from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";

type Role = "customer" | "seller" | "b2b_buyer" | "agent" | "admin" | null;

const PANEL: Record<Exclude<Role, null | "customer">, { href: string; label: string; Icon: typeof Store }> = {
  admin:      { href: "/admin",            label: "Admin",  Icon: LayoutGrid },
  seller:     { href: "/seller/dashboard", label: "Seller", Icon: Store },
  b2b_buyer:  { href: "/b2b/dashboard",    label: "B2B",    Icon: Briefcase },
  agent:      { href: "/agent/dashboard",  label: "Agent",  Icon: BadgeDollarSign }
};

export function TopNav() {
  const { cart, openDrawer, isAuth } = useCart();
  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);
  const [role, setRole] = useState<Role>(null);

  useEffect(() => {
    if (!isAuth) { setRole(null); return; }
    let abort = false;
    fetch("/api/me", { cache: "no-store" })
      .then(r => r.json())
      .then(d => { if (!abort) setRole((d?.role as Role) ?? "customer"); })
      .catch(() => {});
    return () => { abort = true; };
  }, [isAuth]);

  const panel = role && role !== "customer" ? PANEL[role] : null;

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
          {panel ? (
            <Link
              href={panel.href}
              className="inline-flex items-center gap-1.5 bg-navy-800 text-white px-3.5 py-2 rounded-pill text-[13px] font-bold hover:bg-navy-700 transition-colors"
            >
              <panel.Icon size={14} strokeWidth={2} />
              {panel.label} panel
            </Link>
          ) : (
            <Link
              href="/seller/apply"
              className="bg-orange-500 text-white px-3.5 py-2 rounded-pill text-[13px] font-bold shadow-orange hover:bg-orange-600 transition-colors"
            >
              Sell on Tweekart
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
