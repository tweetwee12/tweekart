import { redirect } from "next/navigation";
import { XCircle } from "lucide-react";
import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { getAuthUserId } from "@/features/cart/server";
import { getLatestApplication } from "@/features/seller/server";

export const dynamic = "force-dynamic";

export default async function ApplicationRejectedPage() {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");
  const app = await getLatestApplication(userId);

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[640px] mx-auto px-4 md:px-6 py-16">
          <div className="w-16 h-16 rounded-pill bg-danger-50 text-danger-700 mx-auto flex items-center justify-center mb-4">
            <XCircle size={32} strokeWidth={1.75} />
          </div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight text-center">Application not approved</h1>
          {app?.rejection_reason && (
            <p className="text-sm text-ink-700 mt-3 bg-white border border-ink-200 rounded-md p-4">
              <b>Reason:</b> {app.rejection_reason}
            </p>
          )}
          <p className="text-sm text-ink-600 mt-4 text-center">
            You can address the feedback and re-apply. We&apos;re happy to take another look.
          </p>
          <div className="flex gap-3 justify-center mt-6">
            <Link
              href="/seller/apply"
              className="h-11 px-5 inline-flex items-center rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600"
            >
              Re-apply
            </Link>
            <Link
              href="/account"
              className="h-11 px-5 inline-flex items-center rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
            >
              Back to account
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
