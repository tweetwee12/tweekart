"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, ShieldAlert } from "lucide-react";
import { GstVerifyField, GstVerifyModal, type GstVerificationSummary } from "@/components/GstVerifyField";
import type { SellerGstStatus } from "../gst";

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * GST verification for a seller who is already trading.
 *
 * New applicants prove their GSTIN on the way in (migration 070). Everyone who
 * signed up before that has a GSTIN nobody ever proved — typed into a form and
 * eyeballed by an admin — so this card is how they catch up, and it has to
 * handle three quite different starting points:
 *
 *   - a GSTIN on record, unproven  -> confirm it is theirs, no retyping
 *   - no GSTIN at all              -> enter one, then prove it
 *   - already proven               -> a receipt, and nothing to do
 *
 * It is deliberately not folded into BusinessProfileCard. That card queues
 * edits for an admin to approve; this one does not queue anything, because
 * GSTN answering our OTP is a stronger check than an admin reading a number.
 */
export function GstVerificationCard({ status }: { status: SellerGstStatus }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [justVerified, setJustVerified] = useState<GstVerificationSummary | null>(null);
  // Only used on the "no GSTIN on file" branch, where the seller types one.
  const [typed, setTyped] = useState("");

  const verified = status.verified ?? justVerified?.gstin ?? null;
  const legalName = justVerified?.legal_name ?? status.legal_name;
  const recorded = status.recorded;

  function onVerified(v: GstVerificationSummary) {
    setJustVerified(v);
    setOpen(false);
    // The GSTIN is now on the seller record too, so the business profile card
    // above is stale until the server components re-run.
    router.refresh();
  }

  if (verified) {
    return (
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <BadgeCheck size={18} strokeWidth={1.75} className="text-success-600" />
          GST verification
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm">{verified}</span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill bg-success-50 text-success-700 text-[11px] font-bold">
            <BadgeCheck size={12} strokeWidth={2.5} /> Verified
          </span>
        </div>
        {legalName && <p className="text-[13px] text-ink-600 mt-1">{legalName}</p>}
        <p className="text-[12px] text-ink-500 mt-3">
          Confirmed directly with the GST department. This GSTIN is fixed to your account and can&apos;t be changed
          here &mdash; contact{" "}
          <a className="text-orange-600 font-semibold hover:underline" href="mailto:sellers@tweekart.com">
            sellers@tweekart.com
          </a>{" "}
          if your registration has genuinely changed.
        </p>
      </section>
    );
  }

  return (
    <section className="bg-white border border-warning-500 rounded-xl p-5">
      <h2 className="font-display font-extrabold text-base flex items-center gap-2">
        <ShieldAlert size={18} strokeWidth={1.75} className="text-warning-700" />
        Verify your GST number
      </h2>
      <p className="text-[13px] text-ink-700 mt-2 leading-relaxed">
        Every seller now confirms their GSTIN directly with the GST department. It takes a minute: the department
        sends a one-time password to the mobile number and email registered against your GSTIN, and you enter it
        here. We only ask for your GST portal username &mdash; never your password.
      </p>

      {recorded ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div>
              <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block">
                GSTIN on your account
              </span>
              <span className="font-mono text-sm">{recorded}</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(true)}
              disabled={!GSTIN_RE.test(recorded)}
              className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange enabled:hover:bg-orange-600 disabled:opacity-40"
            >
              Verify this GSTIN
            </button>
          </div>
          {!GSTIN_RE.test(recorded) && (
            <p className="text-[12px] text-danger-700 font-semibold mt-2">
              This doesn&apos;t look like a valid 15-character GSTIN. Email{" "}
              <a className="underline" href="mailto:sellers@tweekart.com">
                sellers@tweekart.com
              </a>{" "}
              and we&apos;ll correct it for you.
            </p>
          )}
          {open && <GstVerifyModal gstin={recorded} onClose={() => setOpen(false)} onVerified={onVerified} />}
        </>
      ) : (
        // No GSTIN on file at all — a seller who registered below the turnover
        // threshold, or before the field was collected. They type one and prove
        // it in a single pass, exactly as a new applicant does.
        <div className="mt-4">
          <GstVerifyField
            value={typed}
            onChange={setTyped}
            hasError={false}
            verification={justVerified}
            onVerified={onVerified}
          />
        </div>
      )}
    </section>
  );
}
