"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, LayoutGrid, PlayCircle, User, ClipboardList, type LucideIcon } from "lucide-react";

// Bottom tab bar for the customer storefront on mobile only (md:hidden). Hidden
// on the role panels and focused flows, which have their own chrome.
const HIDE_PREFIXES = ["/admin", "/seller", "/agent", "/b2b", "/login", "/auth", "/checkout"];

type Tab = {
  href: string;
  label: string;
  Icon: LucideIcon;
  active: (p: string) => boolean;
};

const TABS: Tab[] = [
  { href: "/", label: "Home", Icon: Home, active: p => p === "/" },
  {
    href: "/categories",
    label: "Category",
    Icon: LayoutGrid,
    active: p => p.startsWith("/categories") || p.startsWith("/category")
  },
  { href: "/videos", label: "Video", Icon: PlayCircle, active: p => p.startsWith("/videos") },
  {
    href: "/account",
    label: "Account",
    Icon: User,
    active: p => p.startsWith("/account") && !p.startsWith("/account/orders")
  },
  {
    href: "/account/orders",
    label: "My orders",
    Icon: ClipboardList,
    active: p => p.startsWith("/account/orders")
  }
];

export function MobileTabBar() {
  const pathname = usePathname() || "/";
  // Product detail pages (/products/<slug>) have their own fixed mobile
  // add-to-cart bar, so skip the tab bar there (but keep it on the /products list).
  const onPdp = pathname.startsWith("/products/");
  const hidden = onPdp || HIDE_PREFIXES.some(p => pathname === p || pathname.startsWith(p + "/"));
  if (hidden) return null;

  return (
    <>
      {/* Spacer so page content can scroll clear of the fixed bar. */}
      <div className="h-16 md:hidden" aria-hidden />
      <nav
        className="fixed bottom-0 inset-x-0 z-50 md:hidden bg-white border-t border-ink-200 shadow-[0_-2px_10px_rgba(0,0,0,0.05)] pb-[env(safe-area-inset-bottom)]"
        aria-label="Primary"
      >
        <ul className="grid grid-cols-5">
          {TABS.map(({ href, label, Icon, active }) => {
            const on = active(pathname);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={on ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 h-16 text-[10px] font-semibold transition-colors ${
                    on ? "text-orange-600" : "text-ink-500 hover:text-ink-800"
                  }`}
                >
                  <Icon size={21} strokeWidth={on ? 2.25 : 1.75} />
                  <span className="leading-none">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
