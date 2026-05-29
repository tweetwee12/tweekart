import { Clock } from "lucide-react";
import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";

export default function B2BPendingVerificationPage() {
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[640px] mx-auto px-4 md:px-6 py-16 text-center">
          <div className="w-16 h-16 rounded-pill bg-warning-50 text-warning-700 mx-auto flex items-center justify-center mb-4">
            <Clock size={32} strokeWidth={1.75} />
          </div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">B2B verification pending</h1>
          <p className="text-sm text-ink-600 mt-2">
            Your B2B account is under review by our team. We verify GST and KYC details in 1–2 business days.
            You&apos;ll get an email as soon as your portal is unlocked.
          </p>
          <Link
            href="/account"
            className="inline-block mt-6 h-11 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100 leading-[2.6]"
          >
            Back to account
          </Link>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
