"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Heart, User, ShoppingCart, Store } from "lucide-react";
import { useCart } from "@/features/cart/CartProvider";
import { useIsSeller } from "@/features/seller/useIsSeller";
import { SearchBox } from "@/components/SearchBox";
import { GetAppBanner } from "@/components/GetAppBanner";

export function TopNav() {
  const { cart, openDrawer } = useCart();
  const itemCount = cart.lines.reduce((n, l) => n + l.qty, 0);

  // Desktop-only CTA into the seller programme (lg+ — below that the pill eats
  // the search box). Hidden for people who already sell, and inside the apply
  // flow itself, where it would only point back at the page you are on. Phones
  // have the "Seller" tab in MobileTabBar instead.
  const isSeller = useIsSeller();
  const pathname = usePathname() || "/";
  const showSellerCta = !isSeller && !pathname.startsWith("/seller");

  return (
    <>
    {/* Phones only; the desktop link is in the footer. Not on the page it points to. */}
    {!pathname.startsWith("/download") && <GetAppBanner />}
    <header className="sticky top-0 z-50 bg-white border-b border-ink-200 shadow-xs">
      <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-2.5 md:py-0 md:h-[68px] flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-2.5 md:gap-6">
        {/* flex-1 is basis-0, so once the desktop row gets tight (~1024px with
            the seller CTA shown) this column collapses to 0 and the wordmark
            spills under the search box. basis-auto + shrink-0 pins it to the
            logo's own width; the search box absorbs the difference (md:shrink). */}
        <div className="order-1 flex-1 md:basis-auto md:shrink-0 flex items-center">
          <Link href="/" className="shrink-0" aria-label="Tweekart home">
            <Image
              src="/tweekart-logo.png"
              alt="Tweekart"
              width={934}
              height={190}
              priority
              className="h-7 md:h-8 w-auto"
            />
          </Link>
        </div>

        <SearchBox />

        <div className="order-2 md:order-3 flex-1 flex justify-end">
        <nav className="flex items-center gap-3 md:gap-5 text-sm font-semibold text-ink-600">
          {showSellerCta && (
            <Link
              href="/sell"
              className="hidden lg:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 h-9 px-4 rounded-pill bg-orange-500 text-white text-[13px] font-semibold hover:bg-orange-600 active:scale-[0.98] transition-[background-color,transform] duration-150"
            >
              <Store size={15} strokeWidth={2} className="shrink-0" /> Become a seller
            </Link>
          )}
          <Link href="/account" className="flex items-center gap-1.5 hover:text-orange-600">
            <User size={16} strokeWidth={1.75} /> <span className="hidden sm:inline">Account</span>
          </Link>
          <Link href="/wishlist" className="flex items-center gap-1.5 hover:text-orange-600">
            <Heart size={16} strokeWidth={1.75} /> <span className="hidden sm:inline">Wishlist</span>
          </Link>
          <button
            type="button"
            onClick={openDrawer}
            className="relative px-2 text-navy-800 hover:text-orange-600"
            aria-label={`Cart, ${itemCount} items`}
          >
            <ShoppingCart size={20} strokeWidth={1.75} />
            {itemCount > 0 && (
              <span className="absolute -top-1 right-0 bg-orange-500 text-white text-[10px] font-extrabold rounded-pill px-1.5 min-w-[18px] text-center">
                {itemCount}
              </span>
            )}
          </button>
        </nav>
        </div>
      </div>
    </header>
    </>
  );
}
