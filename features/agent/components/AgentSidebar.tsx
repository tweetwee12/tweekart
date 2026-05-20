"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Store, Wallet, ArrowDownToLine, User } from "lucide-react";

const ITEMS = [
  { href: "/agent/dashboard", label: "Dashboard", Icon: LayoutGrid },
  { href: "/agent/sellers", label: "Referred sellers", Icon: Store },
  { href: "/agent/earnings", label: "Earnings", Icon: Wallet },
  { href: "/agent/withdrawals", label: "Withdrawals", Icon: ArrowDownToLine },
  { href: "/agent/account", label: "Account", Icon: User }
];

export function AgentSidebar() {
  const pathname = usePathname();
  return (
    <nav className="w-60 shrink-0 bg-white border border-ink-200 rounded-xl p-3 sticky top-24" aria-label="Agent navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 px-2 mb-2">Agent</div>
      <ul className="space-y-0.5">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded text-sm font-semibold ${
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
