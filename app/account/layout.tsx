import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { CartProvider } from "@/features/cart/CartProvider";
import { getAuthUserId } from "@/features/cart/server";
import { AccountSidebar } from "@/features/account/components/AccountSidebar";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const userId = await getAuthUserId();
  // Generic "Account" entry: after signing in, land on home (no `next`).
  // Action-driven flows (cart, wishlist, review, order pages) pass their own
  // `next` so they return where they were.
  if (!userId) redirect("/login");

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          <AccountSidebar />
          <div>{children}</div>
        </div>
      </main>
      <StorefrontFooter />
    </CartProvider>
  );
}
