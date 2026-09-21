import { requireSeller } from "@/features/seller/auth";
import { getSellerAccount } from "@/features/seller/server";
import { getSellerBusinessProfile } from "@/features/seller/profile";
import { getGstVerification } from "@/features/seller/gst";
import { BankAccountCard } from "@/features/seller/components/BankAccountCard";
import { BusinessProfileCard } from "@/features/seller/components/BusinessProfileCard";

export const dynamic = "force-dynamic";

export default async function SellerAccountPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const [acct, profile, gstVerification] = await Promise.all([
    getSellerAccount(auth.userId),
    getSellerBusinessProfile(auth.userId),
    getGstVerification(auth.userId)
  ]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Account</h1>
        <p className="text-sm text-ink-600 mt-1">
          Your business profile and the bank account we&apos;ll send payouts to.
          Updates take effect from the next payout cycle.
        </p>
      </header>

      <BusinessProfileCard
        profile={profile}
        suspended={auth.suspended}
        gstVerified={gstVerification?.gstin ?? null}
      />

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Sign-in and status</h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-500">Email</dt>
          <dd>{acct.email ?? "—"}</dd>
          <dt className="text-ink-500">Status</dt>
          <dd>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                acct.status === "active" ? "bg-success-50 text-success-700" :
                acct.status === "suspended" ? "bg-danger-50 text-danger-700" :
                "bg-warning-50 text-warning-700"
              }`}
            >
              {acct.status}
            </span>
          </dd>
        </dl>
        <p className="text-[12px] text-ink-500 mt-4">
          Need to change your sign-in email or pickup address? Contact{" "}
          <a className="text-orange-600 font-semibold hover:underline" href="mailto:sellers@tweekart.com">
            sellers@tweekart.com
          </a>.
        </p>
      </section>

      <BankAccountCard initial={acct.bank_account} />
    </div>
  );
}
