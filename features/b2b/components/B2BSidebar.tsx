"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Boxes, ShoppingCart, ClipboardList, User } from "lucide-react";

const ITEMS = [
  { href: "/b2b/dashboard", label: "Dashboard", Icon: LayoutGrid },
  { href: "/b2b/products", label: "Catalog", Icon: Boxes },
  { href: "/b2b/cart", label: "Bulk cart", Icon: ShoppingCart },
  { href: "/b2b/orders", label: "Orders", Icon: ClipboardList },
  { href: "/b2b/account", label: "Account", Icon: User }
];

export function B2BSidebar() {
  const pathname = usePathname();
  return (
    <nav className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-24" aria-label="B2B navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-b2b-500 px-2 mb-2 flex items-center gap-1">
        <span className="bg-b2b-500 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded">B2B</span>
        Portal
      </div>
      <ul className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold whitespace-nowrap ${
                  active ? "bg-b2b-50 text-b2b-500" : "text-ink-700 hover:bg-ink-100"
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
