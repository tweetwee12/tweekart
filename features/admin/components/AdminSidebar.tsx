"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, FileCheck2, Boxes, Users, Truck, Wallet, FileText, UserCog, History, Briefcase, Ticket, Star, RotateCcw, PanelBottom, BarChart3, Activity, Contact, ArrowLeft, ClipboardList, FileSpreadsheet, Receipt, Percent } from "lucide-react";

const ITEMS = [
  { href: "/admin", label: "Dashboard", Icon: LayoutGrid },
  { href: "/admin/analytics", label: "Traffic", Icon: BarChart3 },
  { href: "/admin/behavior", label: "Behavior", Icon: Activity },
  { href: "/admin/products", label: "Product approval", Icon: FileCheck2 },
  { href: "/admin/products/master-sheet", label: "Product master sheet", Icon: FileSpreadsheet },
  { href: "/admin/catalog", label: "Catalog", Icon: Boxes },
  { href: "/admin/categories", label: "Category commissions", Icon: Percent },
  { href: "/admin/sellers", label: "Sellers", Icon: Users },
  { href: "/admin/sellers/master-sheet", label: "Seller master sheet", Icon: ClipboardList },
  { href: "/admin/b2b", label: "B2B applications", Icon: Briefcase },
  { href: "/admin/customers", label: "Customer master sheet", Icon: Contact },
  { href: "/admin/users", label: "Users", Icon: UserCog },
  { href: "/admin/orders", label: "Orders", Icon: Truck },
  { href: "/admin/sales/master-sheet", label: "Sales master sheet", Icon: Receipt },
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
    <nav className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-6" aria-label="Admin navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-navy-800 px-2 mb-2">Admin</div>
      <ul className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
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
      <div className="mt-2 pt-2 border-t border-ink-200">
        <Link
          href="/"
          className="flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold whitespace-nowrap text-ink-700 hover:bg-ink-100"
        >
          <ArrowLeft size={16} strokeWidth={1.75} />
          Back to store
        </Link>
      </div>
    </nav>
  );
}
