"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  formatRegisterDate,
  gstRegisterFlags,
  gstRegisterVerdict,
  type GstRegisterFailure,
  type GstRegisterRecord
} from "@/lib/gst/register";

/**
 * The GST register's entry for an applicant's GSTIN, beside what they typed
 * (migration 101). Read from the cache by the page; "Check now" asks afresh
 * through /api/admin/sellers/gstin-check, which costs one lookup credit.
 *
 * A lookup proves the registration exists and whose it is — not that the
 * applicant is that business. The flags are what make a borrowed GSTIN stand
 * out: a registered name unlike theirs, or a pickup in another state.
 */
export function GstRegisterPanel({
  gstin,
  record: initial,
  businessName,
  pickupState
}: {
  gstin: string;
  record: GstRegisterRecord | null;
  businessName?: string | null;
  pickupState?: string | null;
}) {
  const router = useRouter();
  // This panel's own fresh check, if it ran one; otherwise whatever the page
  // passes in. Not useState(initial): another application with the same
  // GSTIN gets its record from router.refresh() as a new prop, and a state
  // seeded once would keep showing "Not checked" until a full reload.
  const [checked, setRecord] = useState<GstRegisterRecord | null>(null);
  const record = checked ?? initial;
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setFailure(null);
    try {
      const res = await fetch("/api/admin/sellers/gstin-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gstin })
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; record?: GstRegisterRecord; reason?: GstRegisterFailure };
      if (data.ok && data.record) {
        setRecord(data.record);
        router.refresh();
      } else {
        setFailure(failureText(data.reason));
      }
    } catch {
      setFailure("Could not reach the server.");
    }
    setChecking(false);
  }

  const verdict = record ? gstRegisterVerdict(record) : null;
  const flags = record ? gstRegisterFlags({ record, businessName, pickupState }) : [];

  return (
    <div className="mt-2 rounded-md border border-ink-200 bg-[var(--bg-page)] p-3 text-[12px] text-ink-700">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">GST register</span>
        <VerdictChip verdict={verdict} />
        {record && <span className="text-ink-500">checked {formatCheckedAt(record.checked_at)}</span>}
        <button
          type="button"
          onClick={check}
          disabled={checking}
          className="ml-auto inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-ink-300 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
        >
          <RefreshCw size={12} strokeWidth={2} className={checking ? "animate-spin" : undefined} />
          {checking ? "Checking…" : record ? "Re-check" : "Check now"}
        </button>
      </div>

      {record?.found && (
        <div className="mt-1.5 space-y-0.5">
          <div>
            <span className="font-bold text-ink-900">{record.legal_name ?? "No legal name returned"}</span>
            {record.trade_name && record.trade_name.toUpperCase() !== record.legal_name?.toUpperCase() && (
              <span className="text-ink-600"> · trades as {record.trade_name}</span>
            )}
          </div>
          <div className="text-ink-600">
            {[
              record.constitution,
              record.taxpayer_type,
              record.registration_date ? `registered ${formatRegisterDate(record.registration_date)}` : null
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {record.address && <div className="text-ink-500">{record.address}</div>}
        </div>
      )}

      {!record && !failure && (
        <p className="mt-1.5 text-ink-500">
          Not checked yet. They applied while the lookup was unavailable, or before it existed.
        </p>
      )}

      {flags.length > 0 && (
        <ul className="mt-2 space-y-1">
          {flags.map(f => (
            <li
              key={f.message}
              className={`flex gap-1.5 font-semibold ${f.level === "danger" ? "text-danger-700" : "text-warning-700"}`}
            >
              <AlertTriangle size={13} strokeWidth={2} className="shrink-0 mt-px" />
              <span>{f.message}</span>
            </li>
          ))}
        </ul>
      )}

      {failure && <p className="mt-1.5 font-semibold text-danger-700">{failure}</p>}
    </div>
  );
}

function VerdictChip({ verdict }: { verdict: ReturnType<typeof gstRegisterVerdict> | null }) {
  const [label, tone] =
    verdict === "active"
      ? ["ACTIVE", "bg-success-50 text-success-700"]
      : verdict === "inactive"
        ? ["NOT ACTIVE", "bg-danger-50 text-danger-700"]
        : verdict === "not_found"
          ? ["NOT REGISTERED", "bg-danger-50 text-danger-700"]
          : ["NOT CHECKED", "bg-ink-100 text-ink-700"];
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${tone}`}>{label}</span>;
}

function failureText(reason: GstRegisterFailure | undefined): string {
  switch (reason) {
    case "invalid_gstin":
      return "The GST register says this is not a valid GSTIN — most likely a typo in it.";
    case "not_configured":
      return "GST lookups are not set up: GSTINAPI_KEY is missing from the environment.";
    case "unavailable":
      return "The lookup service did not answer (down, or out of credits). Try again later.";
    default:
      return "Could not check this GSTIN.";
  }
}

function formatCheckedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
