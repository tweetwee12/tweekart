import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { SellerApplyForm } from "./SellerApplyForm";

export default function SellerApplyPage() {
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[720px] mx-auto px-4 md:px-6 py-10">
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Become a Tweekart seller</h1>
          <p className="text-sm text-ink-600 mt-2">
            Tell us about the business. We review applications in 2–3 business days.
          </p>
          <SellerApplyForm />
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
