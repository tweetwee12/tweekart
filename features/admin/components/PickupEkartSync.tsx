"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Send, Upload } from "lucide-react";
import type { SellerPickupRow } from "@/features/shipping/pickup-admin";

type Outcome = {
  seller_id: string;
  seller_code: string | null;
  business_name: string;
  ok: boolean;
  alias?: string;
  already?: true;
  message?: string;
};

type Summary = {
  ok: boolean;
  not_configured?: true;
  registered: number;
  already: number;
  failed: number;
  remaining: number;
  results: Outcome[];
  message?: string;
};

/**
 * The push side of the pickup page.
 *
 * Every registration is a real write to a live Ekart account, so the buttons
 * disable while one is in flight and the outcome of each seller is spelled out
 * rather than collapsed into a toast — when a push fails it is nearly always
 * one seller's address at fault, and the admin needs to know which.
 */
export function PickupEkartSync({ rows }: { rows: SellerPickupRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);

  const pushable = rows.filter(r => r.readiness.state === "ready");
  const synced = rows.filter(r => r.readiness.state === "synced").length;
  const blocked = rows.filter(r => r.readiness.state === "incomplete").length;

  async function call(sellerId?: string): Promise<Summary> {
    const res = await fetch("/api/admin/shipping/pickup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sellerId ? { seller_id: sellerId } : {})
    });
    return (await res.json().catch(() => ({}))) as Summary;
  }

  /**
   * A bulk push comes back in batches (the server can only fit so many Ekart
   * round trips in one invocation), so keep asking until nothing is left —
   * accumulating results so the admin sees one combined report, not the last
   * batch's slice of it.
   */
  async function push(sellerId?: string) {
    setBusy(sellerId ?? "all");
    setDone(0);
    setSummary(null);
    const merged: Summary = { ok: true, registered: 0, already: 0, failed: 0, remaining: 0, results: [] };
    try {
      for (;;) {
        const data = await call(sellerId);
        if (data.not_configured) {
          setSummary(data);
          return;
        }
        merged.registered += data.registered ?? 0;
        merged.already += data.already ?? 0;
        merged.failed += data.failed ?? 0;
        merged.results.push(...(data.results ?? []));
        merged.remaining = data.remaining ?? 0;
        merged.ok = merged.failed === 0;
        setDone(merged.registered + merged.already + merged.failed);

        // Stop when there is nothing left, or when a batch consumed no
        // candidates at all — otherwise a seller the server will not advance
        // past would spin here forever.
        if (!merged.remaining || (data.results?.length ?? 0) === 0) break;
      }
      setSummary(merged);
      if (merged.registered > 0) router.refresh();
    } catch {
      setSummary({
        ...merged,
        ok: false,
        failed: merged.failed + 1,
        message: "Could not reach the server; anything already registered was kept."
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-ink-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-ink-600">
          <span className="font-bold text-navy-800">{synced}</span> registered with Ekart ·{" "}
          <span className="font-bold text-navy-800">{pushable.length}</span> ready to send
          {blocked > 0 && (
            <>
              {" "}
              · <span className="font-bold text-warning-700">{blocked}</span> need an address fix
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => push()}
          disabled={busy !== null || pushable.length === 0}
          className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-orange-500 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed shadow-orange"
        >
          {busy === "all" ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} strokeWidth={2} />}
          {busy === "all"
            ? `Registering ${done} of ${pushable.length}…`
            : `Push all to Ekart${pushable.length > 0 ? ` (${pushable.length})` : ""}`}
        </button>
      </div>

      {summary && <SummaryBanner summary={summary} />}

      <div className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-page)] text-left">
              <tr className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                <th className="px-4 py-2.5">Seller</th>
                <th className="px-4 py-2.5">Pickup address</th>
                <th className="px-4 py-2.5">Phone</th>
                <th className="px-4 py-2.5">Ekart</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-500">
                    No sellers yet.
                  </td>
                </tr>
              )}
              {rows.map(r => (
                <tr key={r.seller_id}>
                  <td className="px-4 py-3 align-top">
                    <div className="font-semibold">{r.business_name}</div>
                    <div className="text-[12px] text-ink-500 font-mono">{r.seller_code ?? "—"}</div>
                  </td>
                  <td className="px-4 py-3 align-top max-w-xs">
                    <PickupAddress row={r} />
                  </td>
                  <td className="px-4 py-3 align-top tabular-nums">{r.phone ?? <Missing />}</td>
                  <td className="px-4 py-3 align-top">
                    <EkartCell row={r} />
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    {r.readiness.state === "ready" && (
                      <button
                        type="button"
                        onClick={() => push(r.seller_id)}
                        disabled={busy !== null}
                        className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {busy === r.seller_id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Send size={14} strokeWidth={2} />
                        )}
                        Push
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Missing() {
  return <span className="text-ink-400">—</span>;
}

function PickupAddress({ row }: { row: SellerPickupRow }) {
  const line = [row.pickup_line1, row.pickup_city, [row.pickup_state, row.pickup_pincode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  if (!line) return <span className="text-ink-400">No pickup address</span>;
  return <span className="text-ink-700">{line}</span>;
}

function EkartCell({ row }: { row: SellerPickupRow }) {
  const r = row.readiness;
  if (r.state === "synced") {
    return (
      <div>
        <span className="inline-flex items-center gap-1 text-[12px] font-bold px-2 py-0.5 rounded-pill bg-success-50 text-success-700">
          <CheckCircle2 size={12} strokeWidth={2.5} />
          Registered
        </span>
        <div className="text-[11px] text-ink-500 font-mono mt-1 break-all">{r.alias}</div>
      </div>
    );
  }
  if (r.state === "ready") {
    return (
      <span className="text-[12px] font-bold px-2 py-0.5 rounded-pill bg-ink-100 text-ink-600">Not sent</span>
    );
  }
  return (
    <div>
      <span className="inline-flex items-center gap-1 text-[12px] font-bold px-2 py-0.5 rounded-pill bg-warning-50 text-warning-700">
        <AlertTriangle size={12} strokeWidth={2.5} />
        Blocked
      </span>
      <div className="text-[11px] text-warning-700 mt-1">Missing {r.missing.join(", ")}</div>
    </div>
  );
}

function SummaryBanner({ summary }: { summary: Summary }) {
  if (summary.not_configured) {
    return (
      <div className="bg-warning-50 border border-warning-500/30 rounded-xl px-4 py-3 text-sm text-warning-700 font-semibold">
        {summary.message ?? "Ekart is not configured on this environment, so nothing was sent."}
      </div>
    );
  }
  const failures = summary.results.filter(r => !r.ok);
  return (
    <div
      className={`rounded-xl px-4 py-3 text-sm border ${
        summary.failed > 0 ? "bg-danger-50 border-danger-100" : "bg-success-50 border-success-500/25"
      }`}
    >
      <div className={`font-bold ${summary.failed > 0 ? "text-danger-700" : "text-success-700"}`}>
        {summary.registered} registered with Ekart
        {summary.already > 0 ? `, ${summary.already} already there` : ""}
        {summary.failed > 0 ? `, ${summary.failed} failed` : ""}
        {summary.message ? ` — ${summary.message}` : ""}
      </div>
      {failures.length > 0 && (
        <ul className="mt-2 space-y-1 text-[13px] text-danger-700">
          {failures.map(f => (
            <li key={f.seller_id}>
              <span className="font-semibold">{f.seller_code ?? f.business_name}</span> — {f.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
