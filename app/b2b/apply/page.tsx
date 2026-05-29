import Link from "next/link";
import { Briefcase } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";

export default function B2BApplyPage() {
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[640px] mx-auto px-4 md:px-6 py-16 text-center">
          <div className="w-16 h-16 rounded-pill bg-orange-50 text-orange-600 mx-auto flex items-center justify-center mb-4">
            <Briefcase size={32} strokeWidth={1.75} />
          </div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">
            Apply for a B2B account
          </h1>
          <p className="text-sm text-ink-600 mt-2">
            The Tweekart B2B portal is available for verified businesses with valid GST.
            Reach out to our team and we&apos;ll set you up with wholesale pricing,
            credit terms, and bulk order tooling in 1&ndash;2 business days.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <a
              href="mailto:b2b@tweekart.com?subject=B2B%20account%20application"
              className="inline-block h-11 px-5 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 leading-[2.6]"
            >
              Email b2b@tweekart.com
            </a>
            <Link
              href="/"
              className="inline-block h-11 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100 leading-[2.6]"
            >
              Back to store
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
