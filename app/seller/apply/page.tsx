import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { requireSeller } from "@/features/seller/auth";
import { getAuthUserId } from "@/features/cart/server";
import { getGstVerification } from "@/features/seller/gst";
import { isGstVerificationRequired, isSellerRegistrationOpen } from "@/features/seller/signup-settings";
import { SellerApplyForm } from "./SellerApplyForm";

export const dynamic = "force-dynamic";

export default async function SellerApplyPage() {
  const auth = await requireSeller();
  if (auth.ok) redirect("/seller/dashboard");
  if (auth.reason === "unauthenticated") redirect("/login?next=/seller/apply");
  if (auth.reason === "pending_application") redirect("/seller/apply/pending");
  // "rejected_application" and "not_seller" both fall through to render the form
  // (rejected applicants re-apply from here — see app/seller/apply/rejected/page.tsx).

  // A GSTIN verified on an earlier visit (or against a rejected application) is
  // permanent proof, so the form starts with the field filled and locked rather
  // than putting them through GSTN's OTP a second time.
  const userId = await getAuthUserId();
  const [verification, gstVerificationRequired, registrationOpen] = await Promise.all([
    userId ? getGstVerification(userId) : null,
    isGstVerificationRequired(),
    isSellerRegistrationOpen()
  ]);

  // The admin's "Allow new seller registration" switch (migration 100) is off.
  if (!registrationOpen) {
    return (
      <CartProvider isAuth={true}>
        <TopNav />
        <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
          <div className="max-w-[720px] mx-auto px-4 md:px-6 py-10">
            <h1 className="font-display font-extrabold text-3xl tracking-tight">Seller registration is closed</h1>
            <p className="text-sm text-ink-600 mt-2">
              We aren&apos;t accepting new sellers right now. Please check back later. Already a seller?{" "}
              <a href="/seller/login" className="font-bold text-orange-600 underline">Log in here</a>.
            </p>
          </div>
        </main>
        <Footer />
      </CartProvider>
    );
  }

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[720px] mx-auto px-4 md:px-6 py-10">
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Become a seller</h1>
          <p className="text-sm text-ink-600 mt-2">
            Tell us about the business. We review applications in 2–3 business days.
          </p>
          <SellerApplyForm
            gstVerificationRequired={gstVerificationRequired}
            verification={
              verification
                ? {
                    gstin: verification.gstin,
                    legal_name: verification.legal_name,
                    trade_name: verification.trade_name,
                    principal_address: verification.principal_address,
                    gstn_status: verification.gstn_status,
                    verified_at: verification.verified_at
                  }
                : null
            }
          />
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
