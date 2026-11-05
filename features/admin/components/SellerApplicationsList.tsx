"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { RejectionDialog } from "./RejectionDialog";
import { GstRegisterPanel } from "./GstRegisterPanel";
import type { GstRegisterRecord } from "@/lib/gst/register";

type App = {
  id: string;
  business_name: string;
  contact_phone: string;
  /** Since migration 090. */
  alternate_phone?: string | null;
  contact_email: string | null;
  gst_number: string | null;
  /** GST portal enrolment number, given instead of a GSTIN (migration 102). */
  gst_enrolment_id?: string | null;
  pan_number: string | null;
  pickup_address: Record<string, string>;
  reason: string | null;
  agreement_version: string | null;
  agreement_accepted_at: string | null;
  /** Null when the GSTIN was not proved — applied while verification was off (087). */
  gst_verified_at?: string | null;
  /** The GST register's entry for gst_number (migration 101); null when never checked. */
  gst_register?: GstRegisterRecord | null;
  created_at: string;
};

export function SellerApplicationsList({ applications }: { applications: App[] }) {
  const router = useRouter();
  const [rejectTarget, setRejectTarget] = useState<App | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, string>>({});

  async function decide(id: string, decision: "approve" | "reject", reason?: string) {
    setPendingId(id);
    setFailures(f => ({ ...f, [id]: "" }));
    let message = "";
    try {
      const res = await fetch(`/api/admin/sellers/applications/${id}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason })
      });
      // A refusal used to be swallowed here, so the button just did nothing and
      // the application sat in the queue with no explanation.
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { reason?: string; pincode?: string };
        message =
          data.reason === "pickup_not_serviceable"
            ? `Ekart does not collect from ${data.pincode ?? "this pincode"}. Fix the pickup address before approving, or reject the application.`
            : `Could not ${decision} this application (${data.reason ?? res.status}).`;
      }
    } catch {
      message = "Could not reach the server.";
    }
    setPendingId(null);
    setRejectTarget(null);
    setFailures(f => ({ ...f, [id]: message }));
    if (!message) router.refresh();
  }

  if (applications.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No pending applications.
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {applications.map(a => (
        <li key={a.id} className="bg-white border border-ink-200 rounded-xl p-5 flex gap-4">
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-display font-extrabold text-lg">{a.business_name}</div>
              {a.gst_number ? (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                    a.gst_verified_at ? "bg-success-50 text-success-700" : "bg-warning-50 text-warning-700"
                  }`}
                >
                  {a.gst_verified_at ? "GST VERIFIED" : "GST NOT VERIFIED"}
                </span>
              ) : (
                // GSTIN is optional since 2026-10-05. Said out loud at review:
                // a seller without one should not sell across state lines.
                <>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-ink-100 text-ink-700" title="Applied without a GSTIN">
                    NO GSTIN
                  </span>
                  <span
                    className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-ink-100 text-ink-700"
                    title="Without a GSTIN, GST law lets them sell only within their own state; checkout enforces it."
                  >
                    OWN STATE ONLY
                  </span>
                </>
              )}
            </div>
            <div className="text-[13px] text-ink-600 mt-0.5">
              {a.contact_phone}
              {a.alternate_phone ? ` · Alt ${a.alternate_phone}` : ""}
              {a.contact_email ? ` · ${a.contact_email}` : ""}
              {a.gst_number ? ` · GST ${a.gst_number}` : ""}
              {!a.gst_number && a.gst_enrolment_id ? ` · Enrolment ${a.gst_enrolment_id}` : ""}
              {a.pan_number ? ` · PAN ${a.pan_number}` : ""}
            </div>
            {/* Applications filed before migration 102 carry neither. */}
            {!a.gst_number && !a.gst_enrolment_id && (
              <p className="text-[12px] font-semibold text-warning-700 mt-1">
                No GSTIN and no GST enrolment number. GST law needs one of them before they sell; after approval
                they&apos;ll be asked to add the enrolment number in their account.
              </p>
            )}
            <div className="text-[12px] text-ink-500 mt-1">
              {a.pickup_address?.line1}, {a.pickup_address?.city}, {a.pickup_address?.district}, {a.pickup_address?.state} {a.pickup_address?.pincode}
            </div>
            {a.gst_number && (
              <GstRegisterPanel
                gstin={a.gst_number}
                record={a.gst_register ?? null}
                businessName={a.business_name}
                pickupState={a.pickup_address?.state}
              />
            )}
            {a.reason && (
              <p className="text-[13px] text-ink-700 mt-2 bg-ink-100 rounded-md p-2">
                <b>Why they want to sell:</b> {a.reason}
              </p>
            )}
            <div className="text-[11px] text-ink-500 mt-2">
              Submitted {new Date(a.created_at).toLocaleDateString("en-IN")}
              {/* Applications submitted before the acceptance checkbox shipped carry
                  no agreement record — say so rather than implying they accepted. */}
              {a.agreement_accepted_at ? (
                <>
                  {" · "}Agreement {a.agreement_version ?? "unknown version"} accepted{" "}
                  {new Date(a.agreement_accepted_at).toLocaleDateString("en-IN")}
                </>
              ) : (
                <> · No agreement on record</>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-2 w-44 shrink-0">
            <button
              type="button"
              onClick={() => decide(a.id, "approve")}
              disabled={pendingId === a.id}
              className="h-10 rounded-md bg-success-500 text-white font-bold disabled:opacity-50 hover:bg-success-700 inline-flex items-center justify-center gap-1"
            >
              <Check size={14} strokeWidth={2} />
              Approve
            </button>
            <button
              type="button"
              onClick={() => setRejectTarget(a)}
              disabled={pendingId === a.id}
              className="h-10 rounded-md border border-danger-500 text-danger-700 font-bold disabled:opacity-50 hover:bg-danger-50 inline-flex items-center justify-center gap-1"
            >
              <X size={14} strokeWidth={2} />
              Reject…
            </button>
            {failures[a.id] && (
              <p className="text-[12px] font-semibold text-danger-700 leading-snug">{failures[a.id]}</p>
            )}
          </div>
        </li>
      ))}
      <RejectionDialog
        open={!!rejectTarget}
        title={`Reject ${rejectTarget?.business_name ?? "application"}?`}
        ctaLabel="Reject application"
        onClose={() => setRejectTarget(null)}
        onConfirm={async reason => {
          if (rejectTarget) await decide(rejectTarget.id, "reject", reason);
        }}
      />
    </ul>
  );
}
