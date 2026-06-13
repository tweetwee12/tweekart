import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { LoginCartMerge } from "@/features/cart/components/LoginCartMerge";
import { getAuthUserId } from "@/features/cart/server";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { ConfettiEffect } from "@/components/ConfettiEffect";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const userId = await getAuthUserId();
  const isAuth = !!userId;
  return (
    <CartProvider isAuth={isAuth}>
      <WishlistProvider isAuth={isAuth}>
        <TopNav />
        <main className="min-h-screen">{children}</main>
        <Footer />
        <CartDrawer />
        <LoginCartMerge />
        <ConfettiEffect />
      </WishlistProvider>
    </CartProvider>
  );
}
