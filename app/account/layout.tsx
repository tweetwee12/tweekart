import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { getAuthUserId } from "@/features/cart/server";
import { AccountSidebar } from "@/features/account/components/AccountSidebar";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login?next=/account");

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          <AccountSidebar />
          <div>{children}</div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
