import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { listAdminSellers, listSellerApplications, listSellerProfileChangeRequests } from "@/features/admin/server";
import { SellersTable } from "@/features/admin/components/SellerControls";
import { SellerApplicationsList } from "@/features/admin/components/SellerApplicationsList";
import { SellerProfileChangesList } from "@/features/admin/components/SellerProfileChangesList";
import { GstVerificationSwitch } from "@/features/admin/components/GstVerificationSwitch";
import { SellerRegistrationSwitch } from "@/features/admin/components/SellerRegistrationSwitch";
import { isGstVerificationRequired, isSellerEmailSignupAllowed } from "@/features/seller/signup-settings";

export const dynamic = "force-dynamic";

export default async function AdminSellersPage() {
  const [sellers, apps, profileChanges, gstVerificationRequired, registrationOpen] = await Promise.all([
    listAdminSellers(),
    listSellerApplications("pending"),
    listSellerProfileChangeRequests("pending"),
    isGstVerificationRequired(),
    isSellerEmailSignupAllowed()
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Sellers</h1>
        <Link
          href="/admin/sellers/master-sheet"
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
        >
          <ClipboardList size={16} strokeWidth={1.75} />
          Open master sheet
        </Link>
      </div>

      <SellerRegistrationSwitch open={registrationOpen} />
      <GstVerificationSwitch required={gstVerificationRequired} />

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Pending applications</h2>
        <SellerApplicationsList applications={apps as Parameters<typeof SellerApplicationsList>[0]["applications"]} />
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline gap-2">
          <h2 className="font-display font-extrabold text-lg">Detail changes to verify</h2>
          {profileChanges.length > 0 && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-warning-50 text-warning-700">
              {profileChanges.length}
            </span>
          )}
        </div>
        <p className="text-[13px] text-ink-600">
          Sellers editing their business name, phone, GSTIN or PAN. Nothing changes on their account until you verify it.
        </p>
        <SellerProfileChangesList requests={profileChanges} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">All sellers</h2>
        <SellersTable sellers={sellers as unknown as Parameters<typeof SellersTable>[0]["sellers"]} />
      </section>
    </div>
  );
}
