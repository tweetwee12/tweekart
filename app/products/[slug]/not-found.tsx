import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";

export default async function NotFound() {
  const isAuth = !!(await getAuthUserId());
  return (
    <CartProvider isAuth={isAuth}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[60vh]">
        <div className="max-w-[640px] mx-auto px-4 md:px-6 py-20 text-center">
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Product not found</h1>
          <p className="text-ink-600 mt-2">
            This product may have been removed, is not yet approved, or is no longer available.
          </p>
          <Link
            href="/products"
            className="inline-flex items-center bg-orange-500 text-white px-5 h-11 rounded-md font-semibold shadow-orange mt-6 hover:bg-orange-600"
          >
            Browse products
          </Link>
        </div>
      </main>
      <StorefrontFooter />
      <CartDrawer />
    </CartProvider>
  );
}
