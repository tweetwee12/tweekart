"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, FileCheck2, Users, Truck, Wallet, FileText, UserCog, History, Briefcase, Ticket, Star, RotateCcw, PanelBottom } from "lucide-react";

const ITEMS = [
  { href: "/admin", label: "Dashboard", Icon: LayoutGrid },
  { href: "/admin/products", label: "Product approval", Icon: FileCheck2 },
  { href: "/admin/sellers", label: "Sellers", Icon: Users },
  { href: "/admin/b2b", label: "B2B applications", Icon: Briefcase },
  { href: "/admin/users", label: "Users", Icon: UserCog },
  { href: "/admin/orders", label: "Orders", Icon: Truck },
  { href: "/admin/finance", label: "Finance", Icon: Wallet },
  { href: "/admin/coupons", label: "Coupons", Icon: Ticket },
  { href: "/admin/reviews", label: "Reviews", Icon: Star },
  { href: "/admin/returns", label: "Returns", Icon: RotateCcw },
  { href: "/admin/cms", label: "CMS", Icon: FileText },
  { href: "/admin/footer", label: "Footer", Icon: PanelBottom },
  { href: "/admin/audit", label: "Audit log", Icon: History }
];

export function AdminSidebar() {
  const pathname = usePathname();
  return (
    <nav className="w-60 shrink-0 bg-white border border-ink-200 rounded-xl p-3 sticky top-24" aria-label="Admin navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-navy-800 px-2 mb-2">Admin</div>
      <ul className="space-y-0.5">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold ${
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
