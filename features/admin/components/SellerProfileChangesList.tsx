"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { RejectionDialog } from "./RejectionDialog";
import type { AdminSellerProfileChange } from "@/features/admin/server/sellers";

/**
 * Verification queue for seller identity edits (migration 061).
 *
 * The whole job here is comparison, so the card leads with a before → after per
 * changed field and says nothing about fields that did not move — an admin
 * scanning ten of these needs the delta, not a re-render of the seller's whole
 * profile. Approving copies the values onto the seller record; rejecting sends
 * the reason back to the seller's Account page.
 */
export function SellerProfileChangesList({ requests }: { requests: AdminSellerProfileChange[] }) {
  const router = useRouter();
  const [rejectTarget, setRejectTarget] = useState<AdminSellerProfileChange | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "reject", reason?: string) {
    setPendingId(id);
    setError(null);
    const res = await fetch(`/api/admin/sellers/profile-changes/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason })
    });
    const out = await res.json().catch(() => ({}));
    setPendingId(null);
    setRejectTarget(null);
    if (!res.ok || !out.ok) {
      setError(
        out.reason === "already_decided"
          ? "Someone else already decided that request. Refreshing."
          : "Couldn't save that decision."
      );
    }
    router.refresh();
  }

  if (requests.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No detail changes awaiting verification.
      </div>
    );
  }

  return (
    <>
      {error && <p className="text-sm text-danger-700 font-semibold">{error}</p>}
      <ul className="space-y-3">
        {requests.map(r => {
          const changes = diff(r);
          return (
            <li key={r.id} className="bg-white border border-ink-200 rounded-xl p-5 flex flex-wrap gap-4">
              <div className="flex-1 min-w-[260px]">
                <div className="font-display font-extrabold text-lg">
                  {r.previous.business_name || r.business_name}
                  {r.seller_code && <span className="font-mono font-normal text-[13px] text-ink-500"> · {r.seller_code}</span>}
                </div>
                <div className="text-[11px] text-ink-500 mt-0.5">
                  Submitted {new Date(r.created_at).toLocaleDateString("en-IN")}
                </div>

                <dl className="mt-3 space-y-1.5">
                  {changes.map(c => (
                    <div key={c.label} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                      <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500 w-28 shrink-0">
                        {c.label}
                      </dt>
                      <dd className="flex items-center gap-2 flex-wrap">
                        <span className={`text-ink-500 line-through ${c.mono ? "font-mono" : ""}`}>{c.from}</span>
                        <ArrowRight size={12} strokeWidth={2} className="text-ink-400 shrink-0" />
                        <span className={`font-bold ${c.mono ? "font-mono" : ""}`}>{c.to}</span>
                      </dd>
                    </div>
                  ))}
                </dl>

                {/* GSTIN embeds its holder's PAN at characters 3–12. The seller
                    form enforces the match, but an admin verifying against a
                    physical certificate should be able to see it lines up. */}
                {r.gst_number && r.gst_number.slice(2, 12) === r.pan_number && (
                  <p className="text-[11px] text-success-700 font-semibold mt-2">
                    PAN matches the PAN embedded in the GSTIN.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 w-44 shrink-0">
                <button
                  type="button"
                  onClick={() => decide(r.id, "approve")}
                  disabled={pendingId === r.id}
                  className="h-10 rounded-md bg-success-500 text-white font-bold disabled:opacity-50 hover:bg-success-700 inline-flex items-center justify-center gap-1"
                >
                  <Check size={14} strokeWidth={2} />
                  Verify &amp; apply
                </button>
                <button
                  type="button"
                  onClick={() => setRejectTarget(r)}
                  disabled={pendingId === r.id}
                  className="h-10 rounded-md border border-danger-500 text-danger-700 font-bold disabled:opacity-50 hover:bg-danger-50 inline-flex items-center justify-center gap-1"
                >
                  <X size={14} strokeWidth={2} />
                  Reject…
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <RejectionDialog
        open={!!rejectTarget}
        title={`Reject changes for ${rejectTarget?.previous.business_name ?? rejectTarget?.business_name ?? "seller"}?`}
        ctaLabel="Reject changes"
        onClose={() => setRejectTarget(null)}
        onConfirm={async reason => {
          if (rejectTarget) await decide(rejectTarget.id, "reject", reason);
        }}
      />
    </>
  );
}

/** Only the fields that actually moved, in the order the seller entered them. */
function diff(r: AdminSellerProfileChange): Array<{ label: string; from: string; to: string; mono?: boolean }> {
  const p = r.previous ?? {};
  const rows = [
    { label: "Business name", from: p.business_name ?? "—", to: r.business_name },
    { label: "Contact phone", from: p.contact_phone ?? "—", to: r.contact_phone },
    { label: "GSTIN", from: p.gst_number ?? "Unregistered", to: r.gst_number ?? "Unregistered", mono: true },
    { label: "PAN", from: p.pan_number ?? "—", to: r.pan_number, mono: true }
  ];
  return rows.filter(row => row.from !== row.to);
}
