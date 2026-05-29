"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Box, Truck, Wallet, User } from "lucide-react";

const ITEMS = [
  { href: "/seller/dashboard", label: "Dashboard", Icon: LayoutGrid },
  { href: "/seller/products", label: "Products", Icon: Box },
  { href: "/seller/orders", label: "Orders", Icon: Truck },
  { href: "/seller/earnings", label: "Earnings", Icon: Wallet },
  { href: "/seller/account", label: "Account", Icon: User }
];

export function SellerSidebar() {
  const pathname = usePathname();
  return (
    <nav className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-24" aria-label="Seller navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 px-2 mb-2">Seller</div>
      <ul className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold whitespace-nowrap ${
                  active ? "bg-orange-50 text-orange-700" : "text-ink-700 hover:bg-ink-100"
                }`}
              >
                <Icon size={16} strokeWidth={1.75} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
