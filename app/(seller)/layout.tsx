import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { requireSeller } from "@/features/seller/auth";
import { SellerSidebar } from "@/features/seller/components/SellerSidebar";
import { SuspendedBanner } from "@/features/seller/components/SuspendedBanner";

export default async function SellerLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireSeller();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/seller/dashboard");
    if (auth.reason === "pending_application") redirect("/seller/apply/pending");
    if (auth.reason === "rejected_application") redirect("/seller/apply/rejected");
    if (auth.reason === "not_seller") redirect("/seller/apply");
  }

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          <SellerSidebar />
          <div>
            {auth.ok && auth.suspended && <SuspendedBanner />}
            {children}
          </div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
