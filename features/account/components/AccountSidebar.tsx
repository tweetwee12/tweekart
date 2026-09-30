"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Package, MapPin, Heart, LifeBuoy, UserCog } from "lucide-react";

const ITEMS = [
  { href: "/account", label: "Overview", Icon: LayoutGrid, exact: true },
  { href: "/account/orders", label: "Orders", Icon: Package },
  { href: "/account/addresses", label: "Addresses", Icon: MapPin },
  { href: "/wishlist", label: "Wishlist", Icon: Heart },
  { href: "/account/support", label: "Help & support", Icon: LifeBuoy },
  { href: "/account/profile", label: "Profile & security", Icon: UserCog }
];

export function AccountSidebar() {
  const pathname = usePathname();
  return (
    <nav className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-24" aria-label="Account navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-navy-800 px-2 mb-2">My account</div>
      <ul className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0">
        {ITEMS.map(({ href, label, Icon, exact }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold whitespace-nowrap ${
                  active ? "bg-navy-800 text-white" : "text-ink-700 hover:bg-ink-100"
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
