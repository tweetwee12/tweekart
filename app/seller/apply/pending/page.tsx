import { redirect } from "next/navigation";
import { Clock } from "lucide-react";
import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { getAuthUserId } from "@/features/cart/server";
import { getLatestApplication } from "@/features/seller/server";

export const dynamic = "force-dynamic";

export default async function ApplicationPendingPage() {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");
  const app = await getLatestApplication(userId);

  // If the application was approved between renders, send them to the dashboard.
  if (app?.status === "approved") redirect("/seller/dashboard");

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[640px] mx-auto px-4 md:px-6 py-16 text-center">
          <div className="w-16 h-16 rounded-pill bg-warning-50 text-warning-700 mx-auto flex items-center justify-center mb-4">
            <Clock size={32} strokeWidth={1.75} />
          </div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Application under review</h1>
          <p className="text-sm text-ink-600 mt-2">
            We&apos;ve received the application for <b className="text-ink-900">{app?.business_name ?? "your business"}</b>.
            Approvals typically take 2–3 business days. We&apos;ll email you when there&apos;s an update.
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
