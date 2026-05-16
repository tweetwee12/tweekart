"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Check, X } from "lucide-react";
import { rupees } from "@/lib/format";
import { RejectionDialog } from "./RejectionDialog";

type Receipt = {
  id: string;
  download_url: string;
  preview_url: string;
  file_name: string;
  content_type: string;
  payer_note: string | null;
  uploaded_at: string;
  order: { id: string; order_no: string; total: number };
};

export function B2BPaymentsReviewer({ receipts }: { receipts: Receipt[] }) {
  const router = useRouter();
  const [rejectTarget, setRejectTarget] = useState<Receipt | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function decide(id: string, decision: "verify" | "reject", reason?: string) {
    setPendingId(id);
    await fetch(`/api/admin/b2b-payments/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason })
    });
    setPendingId(null);
    setRejectTarget(null);
    router.refresh();
  }

  if (receipts.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No pending B2B receipts.
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {receipts.map(r => {
        const isImage = r.content_type.startsWith("image/");
        return (
          <li key={r.id} className="bg-white border border-ink-200 rounded-xl p-5 grid md:grid-cols-[200px_1fr_180px] gap-4">
            <a
              href={r.download_url}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="aspect-[3/4] bg-[var(--bg-page)] border border-ink-200 rounded-md flex items-center justify-center overflow-hidden text-ink-500"
            >
              {isImage && r.preview_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={r.preview_url}
                  alt="receipt"
                  referrerPolicy="no-referrer"
                  className="object-contain w-full h-full"
                />
              ) : (
                <div className="text-center p-3">
                  <FileText size={32} strokeWidth={1.5} />
                  <div className="text-[12px] mt-2 font-bold">View PDF</div>
                </div>
              )}
            </a>
            <div>
              <div className="font-mono text-[13px] text-ink-700">{r.order.order_no}</div>
              <div
                className="font-display font-extrabold text-xl mt-1 text-b2b-500"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {rupees(r.order.total)}
              </div>
              <p className="text-[12px] text-ink-500 mt-1">
                {r.file_name} · uploaded {new Date(r.uploaded_at).toLocaleString("en-IN")}
              </p>
              {r.payer_note && (
                <p className="text-[13px] text-ink-700 mt-2 bg-ink-100 rounded-md p-2">
                  <b>Note:</b> {r.payer_note}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => decide(r.id, "verify")}
                disabled={pendingId === r.id}
                className="h-10 rounded-md bg-success-500 text-white font-bold disabled:opacity-50 hover:bg-success-700 inline-flex items-center justify-center gap-1"
              >
                <Check size={14} strokeWidth={2} /> Verify
              </button>
              <button
                type="button"
                onClick={() => setRejectTarget(r)}
                disabled={pendingId === r.id}
                className="h-10 rounded-md border border-danger-500 text-danger-700 font-bold disabled:opacity-50 hover:bg-danger-50 inline-flex items-center justify-center gap-1"
              >
                <X size={14} strokeWidth={2} /> Reject…
              </button>
            </div>
          </li>
        );
      })}
      <RejectionDialog
        open={!!rejectTarget}
        title="Reject payment receipt?"
        description="The buyer will be refunded once they confirm. Reason is shown to them."
        ctaLabel="Reject receipt"
        onClose={() => setRejectTarget(null)}
        onConfirm={async reason => {
          if (rejectTarget) await decide(rejectTarget.id, "reject", reason);
        }}
      />
    </ul>
  );
}
