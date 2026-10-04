import { redirect } from "next/navigation";
import { requireSeller } from "@/features/seller/auth";
import { SellerPanel } from "@/features/seller/components/SellerPanel";
import { SuspendedBanner } from "@/features/seller/components/SuspendedBanner";
import { ClaimAccountBanner } from "@/features/seller/components/ClaimAccountBanner";
import { AlternatePhoneBanner } from "@/features/seller/components/AlternatePhoneBanner";
import { SellerAppBanner } from "@/features/seller/components/SellerAppBanner";
import { getSellerAlternatePhone } from "@/features/seller/alternate-phone";

export default async function SellerLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireSeller();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/seller/dashboard");
    if (auth.reason === "pending_application") redirect("/seller/apply/pending");
    if (auth.reason === "rejected_application") redirect("/seller/apply/rejected");
    if (auth.reason === "not_seller") redirect("/seller/apply");
  }

  const needsAlternatePhone = auth.ok && !(await getSellerAlternatePhone(auth.userId)).alternate_phone;
  const banners = auth.ok && (auth.suspended || !auth.hasGoogleIdentity || needsAlternatePhone);

  // SellerPanel owns the page chrome, including the <main> landmark.
  return (
    <SellerPanel user={{ name: auth.ok ? auth.displayName : "Seller", role: "Seller" }}>
      {banners && (
        // The banners sit above every seller page, so they carry their own
        // bottom margin rather than relying on the page's own spacing stack.
        <div className="space-y-3 mb-5 print:hidden">
          {auth.ok && auth.suspended && <SuspendedBanner />}
          {auth.ok && !auth.hasGoogleIdentity && <ClaimAccountBanner />}
          {needsAlternatePhone && <AlternatePhoneBanner />}
        </div>
      )}
      {/* After the action banners: those block work, this is only an offer. */}
      <SellerAppBanner />
      {children}
    </SellerPanel>
  );
}
