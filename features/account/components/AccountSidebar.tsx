"use client";
import { useEffect, useRef, useState } from "react";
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

/** Fades whichever edge of the row still has tabs past it. */
function edgeMask(left: boolean, right: boolean): string | undefined {
  if (left && right) return "linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent)";
  if (right) return "linear-gradient(to right, #000 calc(100% - 36px), transparent)";
  if (left) return "linear-gradient(to right, transparent, #000 36px)";
  return undefined;
}

export function AccountSidebar() {
  const pathname = usePathname();
  const listRef = useRef<HTMLUListElement>(null);
  const firstRun = useRef(true);
  const [edges, setEdges] = useState({ left: false, right: false });

  // Below md the menu is one sideways-scrolling row, and only about half of it
  // fits a phone: on a 412px screen "Addresses" ended exactly at the edge, so
  // nothing hinted at the three tabs past it, and on Help & support or Profile
  // the highlighted tab was one of the hidden ones. Bring the current tab into
  // view and fade the edge that has more beyond it. From md up the menu is a
  // plain column that never overflows, so neither does anything.
  useEffect(() => {
    const ul = listRef.current;
    if (!ul) return;
    const update = () => {
      const max = ul.scrollWidth - ul.clientWidth;
      setEdges({ left: ul.scrollLeft > 1, right: max > 1 && ul.scrollLeft < max - 1 });
    };
    const active = ul.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && ul.scrollWidth > ul.clientWidth) {
      const a = active.getBoundingClientRect();
      const u = ul.getBoundingClientRect();
      ul.scrollTo({
        left: ul.scrollLeft + a.left - u.left - (u.width - a.width) / 2,
        behavior: firstRun.current ? "auto" : "smooth"
      });
    }
    firstRun.current = false;
    update();
    ul.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      ul.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [pathname]);

  const mask = edgeMask(edges.left, edges.right);

  return (
    <nav className="w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-24" aria-label="Account navigation">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-navy-800 px-2 mb-2">My account</div>
      <ul
        ref={listRef}
        className="flex gap-1 overflow-x-auto pb-1 md:block md:gap-0 md:space-y-0.5 md:overflow-visible md:pb-0"
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      >
        {ITEMS.map(({ href, label, Icon, exact }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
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
