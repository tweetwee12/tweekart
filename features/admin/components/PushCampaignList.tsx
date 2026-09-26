"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export type CampaignListItem = {
  id: string;
  status: "scheduled" | "sending" | "testing" | "sent" | "cancelled" | "failed";
  audience: "all" | "test";
  title: string;
  titleB: string | null;
  ab_mode: "none" | "split" | "winner";
  test_percent: number | null;
  winner_variant: "A" | "B" | null;
  send_at: string;
  winner_send_at: string | null;
  sent_count: number;
  last_error: string | null;
};

const STATUS: Record<CampaignListItem["status"], { label: string; cls: string }> = {
  scheduled: { label: "Scheduled", cls: "bg-ink-100 text-navy-800" },
  sending: { label: "Sending", cls: "bg-orange-50 text-orange-700" },
  testing: { label: "A/B testing", cls: "bg-warning-50 text-warning-700" },
  sent: { label: "Sent", cls: "bg-success-50 text-success-700" },
  cancelled: { label: "Cancelled", cls: "bg-ink-100 text-ink-600" },
  failed: { label: "Failed", cls: "bg-danger-50 text-danger-700" }
};

const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

// Scheduled, running and recent App push campaigns (push_campaigns, 082),
// with Cancel for anything that has not gone out yet.
export function PushCampaignList({ items }: { items: CampaignListItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(c: CampaignListItem) {
    const what = c.status === "testing" ? "Cancel the winner send? Customers who already got A or B keep it." : `Cancel "${c.title}"? It will not be sent.`;
    if (!confirm(what)) return;
    setBusy(c.id);
    setError(null);
    const res = await fetch(`/api/admin/push/campaign/${c.id}/cancel`, { method: "POST" });
    setBusy(null);
    if (!res.ok) setError("Could not cancel — it may already be sending.");
    router.refresh();
  }

  if (items.length === 0) return null;
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <h2 className="font-display font-extrabold text-base mb-3">Scheduled &amp; recent campaigns</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left pb-2">Campaign</th>
              <th className="text-left pb-2 pl-3">Status</th>
              <th className="text-left pb-2 pl-3">When (IST)</th>
              <th className="text-left pb-2 pl-3">A/B</th>
              <th className="text-right pb-2 pl-3">Sent</th>
              <th className="pb-2 pl-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {items.map(c => {
              const s = STATUS[c.status];
              return (
                <tr key={c.id} className="align-top">
                  <td className="py-2">
                    <Link href={`/admin/push/analytics/campaigns/${c.id}`} className="font-semibold hover:text-orange-700 hover:underline line-clamp-1">
                      {c.title}
                    </Link>
                    {c.titleB && <div className="text-[12px] text-ink-500 line-clamp-1">B: {c.titleB}</div>}
                    {c.audience === "test" && <div className="text-[11px] text-ink-500">Test send to you</div>}
                    {c.last_error && c.status !== "sent" && <div className="text-[11px] text-danger-700">{c.last_error}</div>}
                  </td>
                  <td className="py-2 pl-3">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill whitespace-nowrap ${s.cls}`}>{s.label}</span>
                  </td>
                  <td className="py-2 pl-3 whitespace-nowrap text-ink-700">
                    {when.format(new Date(c.send_at))}
                    {c.winner_send_at && (c.status === "testing" || c.winner_variant) && (
                      <div className="text-[12px] text-ink-500">Winner: {when.format(new Date(c.winner_send_at))}</div>
                    )}
                  </td>
                  <td className="py-2 pl-3 text-ink-700 whitespace-nowrap">
                    {c.ab_mode === "none" ? "—" : c.ab_mode === "split" ? "50/50 split" : `Test ${c.test_percent}% → winner`}
                    {c.winner_variant && <div className="text-[12px] font-semibold text-success-700">{c.winner_variant} won</div>}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums">{c.sent_count}</td>
                  <td className="py-2 pl-3 text-right">
                    {(c.status === "scheduled" || c.status === "testing") && (
                      <button
                        type="button"
                        onClick={() => cancel(c)}
                        disabled={busy === c.id}
                        className="h-8 px-3 inline-flex items-center gap-1 rounded-md border border-ink-300 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
                      >
                        {busy === c.id && <Loader2 size={12} className="animate-spin" />}
                        {c.status === "testing" ? "Cancel winner" : "Cancel"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <div className="text-[13px] font-semibold text-danger-700 mt-2">{error}</div>}
    </section>
  );
}
