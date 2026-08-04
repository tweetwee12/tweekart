"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Box, Truck, Wallet, User, ArrowLeft, RotateCcw, ClipboardList, Tags, ImagePlus, TrendingUp, FileSpreadsheet, Receipt, type LucideIcon } from "lucide-react";

type Item = { href: string; label: string; Icon: LucideIcon };

// Top-level entry point, kept out of the grouped section like the reference panel.
const HOME: Item = { href: "/seller/dashboard", label: "Dashboard", Icon: LayoutGrid };

// Day-to-day trading surfaces, grouped under one heading.
const MANAGE_BUSINESS: Item[] = [
  { href: "/seller/orders", label: "Orders", Icon: Truck },
  { href: "/seller/returns", label: "Returns", Icon: RotateCcw },
  { href: "/seller/products", label: "Products", Icon: Box },
  { href: "/seller/products/master-sheet", label: "Product master sheet", Icon: FileSpreadsheet },
  { href: "/seller/images", label: "Image upload", Icon: ImagePlus },
  { href: "/seller/inventory", label: "Inventory", Icon: ClipboardList },
  { href: "/seller/pricing", label: "B2B pricing", Icon: Tags },
  { href: "/seller/payments", label: "Payments", Icon: Wallet },
  { href: "/seller/sales/master-sheet", label: "Sales master sheet", Icon: Receipt },
  { href: "/seller/reports", label: "Reports", Icon: TrendingUp },
  { href: "/seller/account", label: "Account", Icon: User }
];

function NavLink({ item, active }: { item: Item; active: boolean }) {
  const { href, label, Icon } = item;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold whitespace-nowrap ${
        active ? "bg-orange-50 text-orange-700" : "text-ink-700 hover:bg-ink-100"
      }`}
    >
      <Icon size={16} strokeWidth={1.75} />
      {label}
    </Link>
  );
}

export function SellerSidebar() {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-6"
      aria-label="Seller navigation"
    >
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 px-2 mb-2">Seller</div>

      {/* Mobile keeps a single horizontal scroll strip — a grouped heading mid-scroll
          reads as clutter at that width, so the section label is md-and-up only. */}
      <ul className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0">
        <li className="shrink-0">
          <NavLink item={HOME} active={isActive(HOME.href)} />
        </li>
        <li className="hidden md:block pt-3 pb-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500 px-3">Manage business</span>
        </li>
        {MANAGE_BUSINESS.map(item => (
          <li key={item.href} className="shrink-0">
            <NavLink item={item} active={isActive(item.href)} />
          </li>
        ))}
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
