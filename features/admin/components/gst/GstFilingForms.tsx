"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { gstr8LateFee, isYmd, lateInterest, normaliseCode, type Period } from "@/lib/gst/compliance";

/**
 * The write side of Filings & challans: record a filed GSTR-8 (which locks the
 * month), unlock or re-lock it, add a PMT-06 challan, delete a mistaken one.
 *
 * No browser dialogs: the reason for an unlock or a delete is typed inline.
 * Every action re-reads the page from the server afterwards, so what is shown
 * is what was saved.
 */

const REASONS: Record<string, string> = {
  bad_gstin: "That GSTIN is not in the right format.",
  bad_period: "Pick a valid month.",
  period_not_over: "A month still running cannot have been filed.",
  bad_arn: "The ARN should be 10–20 letters and digits, as printed on the acknowledgement.",
  bad_date: "Enter a real date.",
  date_in_future: "That date is in the future.",
  bad_amount: "Amounts must be numbers of zero or more.",
  cgst_sgst_unequal: "CGST and SGST must be equal — the portal refuses anything else.",
  already_recorded: "A filing is already recorded for this month and state. Tick “correct the existing record” to replace it.",
  not_set_up: "The database migration for filings (105) has not been applied yet.",
  bad_cpin: "The CPIN is 14 digits.",
  bad_cin: "The CIN should be 10–25 letters and digits.",
  empty_challan: "Enter at least one amount.",
  duplicate_cpin: "That CPIN is already recorded.",
  reason_required: "Write a reason (at least 5 characters).",
  not_found: "It no longer exists — reload the page."
};

const explain = (reason: string | undefined) => (reason && REASONS[reason]) || `Couldn't save (${reason ?? "unknown error"}).`;

async function send(url: string, method: "POST" | "DELETE", body: unknown): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await res.json().catch(() => ({ ok: false, reason: `http_${res.status}` }));
  } catch {
    return { ok: false, reason: "network" };
  }
}

const input =
  "h-10 w-full rounded-md border border-ink-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500";
const label = "block text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1";
const primary =
  "h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed";
const secondary =
  "h-9 px-3 inline-flex items-center rounded-md border border-ink-300 text-[13px] font-bold hover:bg-ink-100 disabled:opacity-50";

export type FilingPrefill = {
  state_code: string;
  gstin: string;
  net: number;
  igst: number;
  cgst: number;
  sgst: number;
  exists: boolean;
};

export function RecordFilingForm({ period, due, prefill }: { period: Period; due: string; prefill: FilingPrefill }) {
  const router = useRouter();
  const [f, setF] = useState({
    gstin: prefill.gstin,
    arn: "",
    filed_on: "",
    filed_net: String(prefill.net),
    filed_igst: String(prefill.igst),
    filed_cgst: String(prefill.cgst),
    filed_sgst: String(prefill.sgst),
    note: ""
  });
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const late = isYmd(f.filed_on) ? gstr8LateFee(due, f.filed_on) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const out = await send("/api/admin/gst/filings", "POST", {
      ...f,
      gstin: normaliseCode(f.gstin),
      arn: normaliseCode(f.arn),
      period_year: period.year,
      period_month: period.month,
      replace
    });
    setBusy(false);
    if (out.ok) {
      setMsg({ ok: true, text: "Recorded. The month's GSTR-8 draft is now locked." });
      router.refresh();
    } else setMsg({ ok: false, text: explain(out.reason) });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className={label} htmlFor={`gstin-${prefill.state_code}`}>Filed under GSTIN</label>
          <input id={`gstin-${prefill.state_code}`} className={`${input} font-mono`} value={f.gstin} onChange={set("gstin")} required placeholder="19AAAAA0000A1Z5" />
        </div>
        <div>
          <label className={label} htmlFor={`arn-${prefill.state_code}`}>ARN</label>
          <input id={`arn-${prefill.state_code}`} className={`${input} font-mono`} value={f.arn} onChange={set("arn")} required placeholder="AA191126000123X" />
        </div>
        <div>
          <label className={label} htmlFor={`filed-${prefill.state_code}`}>Filed on</label>
          <input id={`filed-${prefill.state_code}`} type="date" className={input} value={f.filed_on} onChange={set("filed_on")} required />
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(["filed_net", "filed_igst", "filed_cgst", "filed_sgst"] as const).map(k => (
          <div key={k}>
            <label className={label} htmlFor={`${k}-${prefill.state_code}`}>{k === "filed_net" ? "Net value" : k.slice(6).toUpperCase()}</label>
            <input id={`${k}-${prefill.state_code}`} inputMode="decimal" className={`${input} tabular-nums`} value={f[k]} onChange={set(k)} />
          </div>
        ))}
      </div>
      <p className="text-[12px] text-ink-500">Amounts are pre-filled from the orders; change them to what the acknowledgement says was filed.</p>
      <div>
        <label className={label} htmlFor={`note-${prefill.state_code}`}>Note (optional)</label>
        <textarea id={`note-${prefill.state_code}`} className={`${input} h-16 py-2`} value={f.note} onChange={set("note")} maxLength={2000} />
      </div>
      {late && late.days > 0 && (
        <p className="text-[13px] rounded-md bg-warning-50 text-warning-700 font-semibold p-2.5">
          Filed {late.days} day{late.days === 1 ? "" : "s"} after the due date: late fee ₹{late.cgst.toLocaleString("en-IN")} CGST + ₹
          {late.sgst.toLocaleString("en-IN")} SGST (₹{late.total.toLocaleString("en-IN")}), section 47(1).
        </p>
      )}
      {prefill.exists && (
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
          Correct the existing record for this month (the old values are kept in the audit log)
        </label>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className={primary} disabled={busy}>
          {busy ? "Saving…" : prefill.exists ? "Save correction" : "Record filing and lock month"}
        </button>
        {msg && <span className={`text-[13px] font-semibold ${msg.ok ? "text-success-700" : "text-danger-700"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}

export function LockToggle({ filingId, locked }: { filingId: string; locked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go(lock: boolean) {
    setBusy(true);
    setErr(null);
    const out = await send(`/api/admin/gst/filings/${filingId}/lock`, "POST", { locked: lock, reason: lock ? null : reason });
    setBusy(false);
    if (out.ok) {
      setOpen(false);
      setReason("");
      router.refresh();
    } else setErr(explain(out.reason));
  }

  if (!locked) {
    return (
      <button type="button" className={secondary} onClick={() => go(true)} disabled={busy}>
        Lock again
      </button>
    );
  }
  if (!open) {
    return (
      <button type="button" className={secondary} onClick={() => setOpen(true)}>
        Unlock…
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 w-full">
      <input
        className={`${input} flex-1 min-w-[220px]`}
        placeholder="Why does the filed month need to change?"
        value={reason}
        onChange={e => setReason(e.target.value)}
        maxLength={1000}
        autoFocus
      />
      <button type="button" className={secondary} onClick={() => go(false)} disabled={busy || reason.trim().length < 5}>
        Unlock
      </button>
      <button type="button" className="text-[13px] font-semibold text-ink-500 hover:underline" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {err && <span className="text-[13px] font-semibold text-danger-700 w-full">{err}</span>}
    </div>
  );
}

export function ChallanForm({
  period,
  due,
  gstin,
  liability
}: {
  period: Period;
  due: string;
  gstin: string;
  /** TCS owed for the period and state, per the orders — for the interest estimate. */
  liability: { igst: number; cgst: number; sgst: number; total: number };
}) {
  const router = useRouter();
  const [f, setF] = useState({
    gstin,
    cpin: "",
    cin: "",
    bank_ref: "",
    deposited_on: "",
    tax_igst: liability.igst ? String(liability.igst) : "",
    tax_cgst: liability.cgst ? String(liability.cgst) : "",
    tax_sgst: liability.sgst ? String(liability.sgst) : "",
    interest: "",
    late_fee: "",
    note: ""
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const tax = ["tax_igst", "tax_cgst", "tax_sgst"].reduce((t, k) => t + (Number(f[k as "tax_igst"]) || 0), 0);
  const interest = isYmd(f.deposited_on) ? lateInterest(tax, due, f.deposited_on) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const out = await send("/api/admin/gst/challans", "POST", {
      ...f,
      gstin: normaliseCode(f.gstin),
      cpin: normaliseCode(f.cpin),
      cin: normaliseCode(f.cin),
      period_year: period.year,
      period_month: period.month
    });
    setBusy(false);
    if (out.ok) {
      setMsg({ ok: true, text: "Challan recorded." });
      setF({ ...f, cpin: "", cin: "", bank_ref: "", note: "" });
      router.refresh();
    } else setMsg({ ok: false, text: explain(out.reason) });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className={label} htmlFor={`c-gstin-${gstin}`}>GSTIN</label>
          <input id={`c-gstin-${gstin}`} className={`${input} font-mono`} value={f.gstin} onChange={set("gstin")} required />
        </div>
        <div>
          <label className={label} htmlFor={`c-cpin-${gstin}`}>CPIN (14 digits)</label>
          <input id={`c-cpin-${gstin}`} className={`${input} font-mono`} value={f.cpin} onChange={set("cpin")} required inputMode="numeric" />
        </div>
        <div>
          <label className={label} htmlFor={`c-date-${gstin}`}>Paid on</label>
          <input id={`c-date-${gstin}`} type="date" className={input} value={f.deposited_on} onChange={set("deposited_on")} required />
        </div>
        <div>
          <label className={label} htmlFor={`c-cin-${gstin}`}>CIN (from the bank)</label>
          <input id={`c-cin-${gstin}`} className={`${input} font-mono`} value={f.cin} onChange={set("cin")} />
        </div>
        <div>
          <label className={label} htmlFor={`c-ref-${gstin}`}>Bank reference (BRN)</label>
          <input id={`c-ref-${gstin}`} className={input} value={f.bank_ref} onChange={set("bank_ref")} maxLength={40} />
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(
          [
            ["tax_igst", "IGST"],
            ["tax_cgst", "CGST"],
            ["tax_sgst", "SGST"],
            ["interest", "Interest"],
            ["late_fee", "Late fee"]
          ] as const
        ).map(([k, l]) => (
          <div key={k}>
            <label className={label} htmlFor={`c-${k}-${gstin}`}>{l}</label>
            <input id={`c-${k}-${gstin}`} inputMode="decimal" className={`${input} tabular-nums`} value={f[k]} onChange={set(k)} />
          </div>
        ))}
      </div>
      {interest && interest.days > 0 && (
        <p className="text-[13px] rounded-md bg-warning-50 text-warning-700 font-semibold p-2.5">
          Paid {interest.days} day{interest.days === 1 ? "" : "s"} after the due date: interest at 18% a year on ₹
          {tax.toLocaleString("en-IN")} is about ₹{interest.interest.toLocaleString("en-IN")} (section 50(1)).
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className={primary} disabled={busy}>
          {busy ? "Saving…" : "Add challan"}
        </button>
        {msg && <span className={`text-[13px] font-semibold ${msg.ok ? "text-success-700" : "text-danger-700"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}

export function DeleteChallanButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setErr(null);
    const out = await send(`/api/admin/gst/challans/${id}`, "DELETE", { reason });
    setBusy(false);
    if (out.ok) router.refresh();
    else setErr(explain(out.reason));
  }

  if (!open) {
    return (
      <button type="button" className="text-[12px] font-semibold text-danger-700 hover:underline" onClick={() => setOpen(true)}>
        Delete…
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        className="h-8 rounded-md border border-ink-300 px-2 text-[12px] min-w-[180px]"
        placeholder="Reason (keyed in by mistake…)"
        value={reason}
        onChange={e => setReason(e.target.value)}
        autoFocus
      />
      <button type="button" className="text-[12px] font-bold text-danger-700 hover:underline disabled:opacity-50" onClick={go} disabled={busy || reason.trim().length < 5}>
        Delete
      </button>
      <button type="button" className="text-[12px] text-ink-500 hover:underline" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {err && <span className="text-[12px] text-danger-700 w-full">{err}</span>}
    </div>
  );
}
