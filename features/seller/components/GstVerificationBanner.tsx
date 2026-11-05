import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import type { SellerGstStatus } from "../gst";

/**
 * Tells a seller who signed up before migration 070 that their GSTIN still
 * needs confirming with the GST department, and sends them to the account page
 * to do it. Renders nothing once it is verified.
 *
 * Deliberately a prompt, not a block: these sellers have live listings and open
 * orders, and pulling them off sale over a check that did not exist when they
 * joined would punish them for our change. The banner stays until it is done.
 */
export function GstVerificationBanner({ status }: { status: SellerGstStatus }) {
  if (status.verified) return null;

  const hasGstin = !!status.recorded;
  // A GSTIN is optional since 2026-10-05. Without one, what GST law asks for is
  // the portal's enrolment number (Notification 37/2023, migration 102) — not a
  // GSTIN — and once that is on file there is nothing to nag about.
  if (!hasGstin) {
    if (status.enrolment_id) return null;
    return (
      <div className="flex flex-wrap items-start gap-3 rounded-xl border border-warning-500 bg-warning-50 px-4 py-3.5">
        <ShieldAlert size={20} strokeWidth={1.75} className="text-warning-700 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-[220px] text-[13px] text-ink-700 leading-snug">
          <p className="font-bold text-ink-900">Add your GST enrolment number</p>
          <p className="mt-0.5">
            You sell without a GSTIN, so GST law needs the free enrolment number from the GST portal. Without a
            GSTIN your products are delivered only within your own state.
          </p>
        </div>
        <Link
          href="/seller/account"
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600 shrink-0"
        >
          Add enrolment number
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border border-warning-500 bg-warning-50 px-4 py-3.5">
      <ShieldAlert size={20} strokeWidth={1.75} className="text-warning-700 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-[220px] text-[13px] text-ink-700 leading-snug">
        <p className="font-bold text-ink-900">
          {hasGstin ? "Confirm your GST number" : "Add and confirm your GST number"}
        </p>
        <p className="mt-0.5">
          {hasGstin ? (
            <>
              Your GSTIN <span className="font-mono">{status.recorded}</span> hasn&apos;t been confirmed with the GST
              department yet. It takes a minute &mdash; they send a one-time password to the mobile number and email
              registered against it.
            </>
          ) : (
            <>
              Every seller now confirms a GSTIN directly with the GST department. Add yours and verify it with the
              one-time password they send you.
            </>
          )}
        </p>
      </div>
      <Link
        href="/seller/account"
        className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600 shrink-0"
      >
        {hasGstin ? "Verify GST number" : "Add GST number"}
      </Link>
    </div>
  );
}
