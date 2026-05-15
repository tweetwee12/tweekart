"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Star, CheckCircle2, XCircle, Loader2, BadgeCheck } from "lucide-react";
import type { AdminReviewRow } from "@/features/admin/server";

const statusBadge: Record<string, string> = {
  pending: "bg-warning-50 text-warning-700",
  approved: "bg-success-50 text-success-700",
  rejected: "bg-danger-50 text-danger-700"
};

export function ReviewsModerationList({ reviews }: { reviews: AdminReviewRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function decide(id: string, decision: "approve" | "reject") {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/reviews/${id}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) alert(`Failed: ${out.reason ?? res.statusText}`);
      else startTransition(() => router.refresh());
    } finally { setBusyId(null); }
  }

  if (reviews.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        Nothing to moderate.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {reviews.map(r => {
        const busy = busyId === r.id;
        return (
          <article
            key={r.id}
            className={`bg-white border border-ink-200 rounded-xl p-5 ${busy ? "opacity-50" : ""}`}
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[12px] text-ink-600">
                  {r.product ? (
                    <Link href={`/products/${r.product.slug}`} className="font-semibold text-navy-800 hover:underline">
                      {r.product.name}
                    </Link>
                  ) : (
                    <span className="text-ink-500">deleted product</span>
                  )}
                  <span>·</span>
                  <span>{r.user_email ?? r.user_id.slice(0, 8) + "…"}</span>
                  {r.verified_purchase && (
                    <span className="inline-flex items-center gap-1 text-success-700 font-semibold">
                      <BadgeCheck size={12} strokeWidth={2} /> verified
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      size={14}
                      strokeWidth={1.75}
                      className={i < r.rating ? "fill-orange-500 text-orange-500" : "text-ink-300"}
                    />
                  ))}
                  <span className="text-[12px] text-ink-500 ml-1">{r.rating}/5</span>
                </div>
              </div>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status]}`}>
                {r.status}
              </span>
            </header>

            {r.title && <h3 className="font-semibold text-sm mt-3">{r.title}</h3>}
            {r.body && <p className="text-sm text-ink-700 mt-1 whitespace-pre-wrap">{r.body}</p>}

            <footer className="flex items-center justify-between mt-4">
              <span className="text-[11px] text-ink-500">
                {new Date(r.created_at).toLocaleString("en-IN")}
              </span>
              {busy ? (
                <Loader2 size={16} className="animate-spin text-ink-500" />
              ) : (
                <div className="flex items-center gap-2">
                  {r.status !== "approved" && (
                    <button
                      type="button"
                      onClick={() => decide(r.id, "approve")}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-success-50 border border-success-200 text-success-700 text-[12px] font-bold hover:bg-success-100"
                    >
                      <CheckCircle2 size={14} strokeWidth={2} />
                      Approve
                    </button>
                  )}
                  {r.status !== "rejected" && (
                    <button
                      type="button"
                      onClick={() => decide(r.id, "reject")}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50"
                    >
                      <XCircle size={14} strokeWidth={2} />
                      Reject
                    </button>
                  )}
                </div>
              )}
            </footer>
          </article>
        );
      })}
    </div>
  );
}
