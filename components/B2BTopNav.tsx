import Link from "next/link";
import Image from "next/image";
import { ClipboardList, User } from "lucide-react";
import { B2BCartLink } from "@/features/b2b/components/B2BCartLink";
import { B2BSearchBox } from "@/components/B2BSearchBox";

// Storefront-styled top nav for the B2B surface — visually identical to the
// customer TopNav, but every destination points at the B2B portal routes and
// the search targets the wholesale catalog. No B2C CartProvider dependency.
export function B2BTopNav() {
  return (
    <header className="sticky top-0 z-50 bg-white border-b border-ink-200 shadow-xs">
      <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-2.5 md:py-0 md:h-[68px] flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-2.5 md:gap-6">
        <div className="order-1 flex-1 flex items-center gap-2">
          <Link href="/b2b" className="shrink-0" aria-label="Tweekart Business home">
            <Image
              src="/tweekart-logo.png"
              alt="Tweekart"
              width={934}
              height={190}
              priority
              className="h-7 md:h-8 w-auto"
            />
          </Link>
          <span className="hidden sm:inline bg-navy-800 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wide">
            Business
          </span>
        </div>

        <B2BSearchBox />

        <div className="order-2 md:order-3 flex-1 flex justify-end">
          <nav className="flex items-center gap-3 md:gap-5 text-sm font-semibold text-ink-600">
            <Link href="/b2b/orders" className="flex items-center gap-1.5 hover:text-orange-600">
              <ClipboardList size={16} strokeWidth={1.75} /> <span className="hidden sm:inline">Orders</span>
            </Link>
            <Link href="/b2b/account" className="flex items-center gap-1.5 hover:text-orange-600">
              <User size={16} strokeWidth={1.75} /> <span className="hidden sm:inline">Account</span>
            </Link>
            <B2BCartLink />
          </nav>
        </div>
      </div>
    </header>
  );
}
