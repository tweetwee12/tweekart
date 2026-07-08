import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { LoginCartMerge } from "@/features/cart/components/LoginCartMerge";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { ConfettiEffect } from "@/components/ConfettiEffect";

// No server-side auth read here: the providers resolve auth on the client, so
// this layout reads no cookies and the storefront pages stay static / ISR-cached
// at the edge (a cookie read here would force the whole route tree dynamic).
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <CartProvider>
      <WishlistProvider>
        <TopNav />
        <main className="min-h-screen">{children}</main>
        {/* Desktop footer only — the bottom tab bar (md:hidden) covers mobile. */}
        <div className="hidden md:block">
          <Footer />
        </div>
        <CartDrawer />
        <LoginCartMerge />
        <ConfettiEffect />
      </WishlistProvider>
    </CartProvider>
  );
}
