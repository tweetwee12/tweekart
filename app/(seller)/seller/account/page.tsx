import { requireSeller } from "@/features/seller/auth";
import { getSellerAccount, getSellerPickup } from "@/features/seller/server";
import { getSellerBusinessProfile } from "@/features/seller/profile";
import { getSellerGstStatus } from "@/features/seller/gst";
import { BankAccountCard } from "@/features/seller/components/BankAccountCard";
import { BusinessProfileCard } from "@/features/seller/components/BusinessProfileCard";
import { PickupAddressCard } from "@/features/seller/components/PickupAddressCard";
import { GstVerificationCard } from "@/features/seller/components/GstVerificationCard";
import { GstEnrolmentCard } from "@/features/seller/components/GstEnrolmentCard";
import { AlternatePhoneCard } from "@/features/seller/components/AlternatePhoneCard";
import { getSellerAlternatePhone } from "@/features/seller/alternate-phone";
import { listWarehouses } from "@/features/shipping/warehouses";
import { WarehousesCard } from "@/features/seller/components/WarehousesCard";

export const dynamic = "force-dynamic";

export default async function SellerAccountPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const [acct, profile, gstStatus, pickup, phones, warehouses] = await Promise.all([
    getSellerAccount(auth.userId),
    getSellerBusinessProfile(auth.userId),
    getSellerGstStatus(auth.userId),
    getSellerPickup(auth.userId),
    getSellerAlternatePhone(auth.userId),
    listWarehouses(auth.userId)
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

      {/* First while missing: without it no parcel can be booked (090). */}
      {!phones.alternate_phone && <AlternatePhoneCard alternatePhone={null} contactPhone={phones.contact_phone} />}

      {/* No GSTIN: GST law needs the portal's enrolment number instead, and
          limits them to their own state (Notification 37/2023, migration 102). */}
      {!gstStatus.recorded && <GstEnrolmentCard enrolmentId={gstStatus.enrolment_id} state={pickup.state} />}

      {/* Above the profile card: until the GSTIN is proven, verifying it is the
          one thing on this page that needs doing, and the profile card's GSTIN
          field is the thing it unlocks/locks. */}
      <GstVerificationCard status={gstStatus} />

      <BusinessProfileCard profile={profile} suspended={auth.suspended} gstVerified={gstStatus.verified} />

      {phones.alternate_phone && <AlternatePhoneCard alternatePhone={phones.alternate_phone} contactPhone={phones.contact_phone} />}

      {/* Warehouses (109) replace the single pickup address; before the
          migration is applied, the old card still edits it. */}
      {warehouses.available ? (
        <WarehousesCard warehouses={warehouses.items} suspended={auth.suspended} />
      ) : (
        <PickupAddressCard pickup={pickup} suspended={auth.suspended} />
      )}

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
          Need to change your sign-in email? Contact{" "}
          <a className="text-orange-600 font-semibold hover:underline" href="mailto:sellers@tweekart.com">
            sellers@tweekart.com
          </a>.
        </p>
      </section>

      <BankAccountCard initial={acct.bank_account} />
    </div>
  );
}
