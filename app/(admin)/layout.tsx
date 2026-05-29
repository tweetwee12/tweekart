import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { requireAdmin } from "@/features/admin/auth";
import { AdminSidebar } from "@/features/admin/components/AdminSidebar";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireAdmin();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/admin");
    redirect("/");
  }
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          <AdminSidebar />
          <div>{children}</div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
