import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { requireB2BUser } from "@/features/b2b/auth";

export default async function B2BLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireB2BUser();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/b2b/dashboard");
    if (auth.reason === "not_b2b_role") redirect("/b2b/apply");
    if (auth.reason === "not_verified") redirect("/b2b/pending-verification");
    if (auth.reason === "suspended") redirect("/account/suspended");
  }
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen">{children}</main>
      <Footer />
    </CartProvider>
  );
}
