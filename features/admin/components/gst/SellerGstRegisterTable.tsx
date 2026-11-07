"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SellerGstFlag, SellerGstRow } from "@/features/admin/server/gstSellers";

/**
 * The seller GST register, filterable, with "Check" per GSTIN and a capped
 * bulk check.
 *
 * Every check is a paid gstinapi.in lookup, so nothing here checks on its own:
 * a bulk run is pressed, says how many lookups it will spend first, and stops
 * at BULK_MAX per press. Checks run one after another, not in parallel, so a
 * provider outage stops the run instead of failing fifty requests at once.
 */

const BULK_MAX = 25;

type Filter = "all" | "problems" | "unchecked" | "stale" | "composition" | "unregistered" | "no_enrolment" | "state_mismatch" | "multi_warehouse" | "shared" | "suspended";

const FILTERS: { key: Filter; label: string; test: (r: SellerGstRow) => boolean }[] = [
  { key: "all", label: "All", test: () => true },
  { key: "problems", label: "Register problems", test: r => r.flags.includes("register_inactive") || r.flags.includes("register_not_found") },
  { key: "unchecked", label: "Never checked", test: r => r.flags.includes("not_checked") },
  { key: "stale", label: "Checked 30+ days ago", test: r => r.flags.includes("stale_check") },
  { key: "composition", label: "Composition", test: r => r.type === "composition" },
  { key: "unregistered", label: "No GSTIN", test: r => r.type === "unregistered" },
  { key: "no_enrolment", label: "No enrolment no.", test: r => r.flags.includes("no_enrolment") },
  { key: "state_mismatch", label: "State mismatch", test: r => r.flags.includes("state_mismatch") || r.flags.includes("warehouse_out_of_state") },
  { key: "multi_warehouse", label: "2+ warehouses", test: r => r.warehouses.length > 1 },
  { key: "shared", label: "Shared GSTIN", test: r => r.flags.includes("shared_gstin") },
  { key: "suspended", label: "Suspended", test: r => r.account_status === "suspended" }
];

const FLAG_TEXT: Record<SellerGstFlag, string> = {
  register_inactive: "Cancelled/suspended on register",
  register_not_found: "Not on the register",
  not_checked: "Never checked",
  stale_check: "Check is old",
  no_enrolment: "No enrolment no.",
  state_mismatch: "Pickup state ≠ GSTIN state",
  warehouse_out_of_state: "Warehouse outside GSTIN state",
  shared_gstin: "GSTIN shared"
};

const DANGER: SellerGstFlag[] = ["register_inactive", "register_not_found", "shared_gstin"];

const TYPE_LABEL: Record<SellerGstRow["type"], string> = {
  regular: "Regular",
  composition: "Composition",
  unregistered: "Unregistered",
  unchecked: "Not checked"
};

function day(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function SellerGstRegisterTable({ rows, initialFilter }: { rows: SellerGstRow[]; initialFilter: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(
    (FILTERS.find(f => f.key === initialFilter)?.key ?? "all") as Filter
  );
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number; failed: number; note?: string } | null>(null);
  const [rowMsg, setRowMsg] = useState<Record<string, string>>({});

  const counts = useMemo(() => Object.fromEntries(FILTERS.map(f => [f.key, rows.filter(f.test).length])), [rows]);
  const shown = useMemo(() => {
    const test = FILTERS.find(f => f.key === filter)!.test;
    const q = query.trim().toLowerCase();
    return rows.filter(
      r =>
        test(r) &&
        (!q ||
          r.business_name.toLowerCase().includes(q) ||
          (r.seller_code ?? "").toLowerCase().includes(q) ||
          (r.gstin ?? "").toLowerCase().includes(q) ||
          (r.register?.legal_name ?? "").toLowerCase().includes(q))
    );
  }, [rows, filter, query]);

  // Unique GSTINs in view that a check would refresh, active sellers first.
  const checkable = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of [...shown].sort((a, b) => Number(a.account_status !== "active") - Number(b.account_status !== "active"))) {
      if (r.gstin && !seen.has(r.gstin)) {
        seen.add(r.gstin);
        out.push(r.gstin);
      }
    }
    return out;
  }, [shown]);

  async function check(gstin: string): Promise<{ ok: boolean; reason?: string }> {
    try {
      const res = await fetch("/api/admin/sellers/gstin-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gstin })
      });
      return await res.json().catch(() => ({ ok: false, reason: `http_${res.status}` }));
    } catch {
      return { ok: false, reason: "network" };
    }
  }

  async function checkOne(sellerId: string, gstin: string) {
    setBusy(sellerId);
    const out = await check(gstin);
    setBusy(null);
    setRowMsg(m => ({ ...m, [sellerId]: out.ok ? "Checked" : `Not checked: ${out.reason ?? "error"}` }));
    if (out.ok) router.refresh();
  }

  async function checkMany() {
    const list = checkable.slice(0, BULK_MAX);
    setBulk({ done: 0, total: list.length, failed: 0 });
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      const out = await check(list[i]);
      if (!out.ok) {
        failed++;
        // Out of credits or not configured: every later call would fail too.
        if (out.reason === "unavailable" || out.reason === "not_configured") {
          setBulk({ done: i + 1, total: list.length, failed, note: `Stopped: the register lookup is ${out.reason === "not_configured" ? "not configured" : "unavailable (down or out of credits)"}.` });
          router.refresh();
          return;
        }
      }
      setBulk({ done: i + 1, total: list.length, failed });
    }
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map(f => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`h-8 px-3 rounded-pill text-[12px] font-bold border ${
              filter === f.key ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
            }`}
          >
            {f.label} <span className="tabular-nums opacity-70">{counts[f.key]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search name, code, GSTIN or legal name"
          className="h-10 flex-1 min-w-[220px] rounded-md border border-ink-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        <button
          type="button"
          onClick={checkMany}
          disabled={checkable.length === 0 || (bulk !== null && bulk.done < bulk.total)}
          className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100 disabled:opacity-50"
        >
          Check {Math.min(checkable.length, BULK_MAX)} GSTIN{Math.min(checkable.length, BULK_MAX) === 1 ? "" : "s"} in this view
        </button>
      </div>
      <p className="text-[12px] text-ink-500">
        Each check is one paid lookup on gstinapi.in (roughly ₹0.40–0.80) and replaces the stored answer. A bulk check
        does at most {BULK_MAX} per press, one at a time.
      </p>
      {bulk && (
        <p className="text-[13px] font-semibold text-ink-700">
          Checked {bulk.done} of {bulk.total}
          {bulk.failed ? ` · ${bulk.failed} failed` : ""}. {bulk.note ?? (bulk.done === bulk.total ? "Done." : "")}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
              <th className="py-2 pr-3">Seller</th>
              <th className="py-2 pr-3">GSTIN / enrolment</th>
              <th className="py-2 pr-3">Type</th>
              <th className="py-2 pr-3">GST register</th>
              <th className="py-2 pr-3">State</th>
              <th className="py-2 pr-3">Sells to</th>
              <th className="py-2 pr-3" />
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.seller_id} className="border-b border-ink-100 align-top">
                <td className="py-2 pr-3">
                  <div className="font-semibold">{r.business_name}</div>
                  <div className="text-[11px] text-ink-500">
                    {r.seller_code ?? "No code"}
                    {r.account_status !== "active" && <span className="ml-1.5 font-bold uppercase text-danger-700">{r.account_status}</span>}
                  </div>
                  {r.flags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {r.flags.map(f => (
                        <span
                          key={f}
                          className={`inline-flex h-5 px-1.5 items-center rounded text-[10px] font-bold ${
                            DANGER.includes(f) ? "bg-danger-50 text-danger-700" : "bg-warning-50 text-warning-700"
                          }`}
                        >
                          {FLAG_TEXT[f]}
                        </span>
                      ))}
                    </div>
                  )}
                  {r.shared_with.length > 0 && <div className="text-[11px] text-danger-700 mt-0.5">Also used by {r.shared_with.join(", ")}</div>}
                </td>
                <td className="py-2 pr-3 font-mono text-[12px] whitespace-nowrap">
                  {r.gstin ?? (r.enrolment_id ? <span title="GST enrolment number">ENR {r.enrolment_id}</span> : <span className="text-danger-700 font-sans">None</span>)}
                  {r.otp_verified && <div className="font-sans text-[11px] text-success-700 font-bold">OTP verified</div>}
                </td>
                <td className="py-2 pr-3 whitespace-nowrap">{TYPE_LABEL[r.type]}</td>
                <td className="py-2 pr-3">
                  {r.register ? (
                    <>
                      <div className={r.flags.includes("register_inactive") || r.flags.includes("register_not_found") ? "text-danger-700 font-semibold" : ""}>
                        {r.register.found ? r.register.status ?? "Found" : "Not found"}
                        {r.register.cancellation_date ? ` · ${day(r.register.cancellation_date)}` : ""}
                      </div>
                      {r.register.legal_name && <div className="text-[11px] text-ink-600">{r.register.legal_name}</div>}
                      <div className="text-[11px] text-ink-400">Checked {day(r.register.checked_at)}</div>
                    </>
                  ) : r.gstin ? (
                    <span className="text-ink-500">Not checked</span>
                  ) : (
                    <span className="text-ink-400">—</span>
                  )}
                </td>
                <td className="py-2 pr-3 text-[12px]">
                  <div>{r.gstin_state ?? "—"}</div>
                  {r.warehouses.length > 1 ? (
                    <div className="text-ink-500">
                      {r.warehouses.length} warehouses:
                      {r.warehouses.map(w => (
                        <div key={`${w.label}-${w.pincode}`} className={w.state_code && r.gstin_state_code && w.state_code !== r.gstin_state_code ? "text-danger-700 font-semibold" : ""}>
                          {w.label}{w.is_default ? " (main)" : ""} · {w.city} {w.pincode} · {w.state_code ?? "?"}
                        </div>
                      ))}
                    </div>
                  ) : (
                    r.pickup_state && <div className="text-ink-500">Pickup: {r.pickup_state}</div>
                  )}
                </td>
                <td className="py-2 pr-3 whitespace-nowrap">{r.own_state_only ? "Own state only" : "All India"}</td>
                <td className="py-2 pr-3 text-right whitespace-nowrap">
                  {r.gstin && (
                    <button
                      type="button"
                      onClick={() => checkOne(r.seller_id, r.gstin!)}
                      disabled={busy === r.seller_id}
                      className="h-8 px-3 rounded-md border border-ink-300 text-[12px] font-bold hover:bg-ink-100 disabled:opacity-50"
                    >
                      {busy === r.seller_id ? "Checking…" : r.register ? "Re-check" : "Check"}
                    </button>
                  )}
                  {rowMsg[r.seller_id] && <div className="text-[11px] text-ink-500 mt-1">{rowMsg[r.seller_id]}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="text-[13px] text-ink-600 py-4">No sellers match.</p>}
      </div>
      <p className="text-[12px] text-ink-500">
        To block or unblock a seller, use Suspend on the{" "}
        <Link href="/admin/sellers" className="text-orange-600 font-semibold hover:underline">Sellers</Link> page. GSTIN and
        state changes a seller asks for go through the profile change queue there, which keeps their history.
      </p>
    </div>
  );
}
