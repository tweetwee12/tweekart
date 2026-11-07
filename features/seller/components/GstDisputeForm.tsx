"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const KINDS: { value: string; label: string }[] = [
  { value: "tcs_amount", label: "TCS amount is wrong" },
  { value: "missing_parcel", label: "A parcel is missing" },
  { value: "not_in_gstr2b", label: "TCS not showing in my GSTR-2B" },
  { value: "wrong_gstin", label: "Wrong GSTIN used" },
  { value: "other", label: "Something else" }
];

const REASONS: Record<string, string> = {
  bad_month: "Pick a month.",
  bad_kind: "Pick what is wrong.",
  description_too_short: "Describe the problem in at least 10 characters.",
  description_too_long: "Keep the description under 2,000 characters.",
  bad_amount: "The expected amount must be a number.",
  order_not_found: "That order number isn't one of your orders.",
  too_many_open: "You have 20 open reports. Please wait for answers before adding more.",
  not_set_up: "Reporting isn't available yet. Please try again later."
};

/**
 * "Report a mismatch" on the seller's GST statement: the month, what is
 * wrong, optionally the order and the figure they expected. Lands in the
 * admin's queue on Reconciliation (migration 108).
 */
export function GstDisputeForm({ month, months }: { month: string; months: { value: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ month, kind: "tcs_amount", order_no: "", claimed_amount: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/seller/gst/disputes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(f)
      });
      const out = await res.json().catch(() => ({ ok: false }));
      if (out.ok) {
        setMsg({ ok: true, text: `Reported as ${out.case_no}. We'll reply here.` });
        setF({ ...f, order_no: "", claimed_amount: "", description: "" });
        setOpen(false);
        router.refresh();
      } else setMsg({ ok: false, text: REASONS[out.reason] ?? "Couldn't send the report. Please try again." });
    } catch {
      setMsg({ ok: false, text: "Couldn't reach Tweekart. Please try again." });
    }
    setBusy(false);
  }

  const input = "h-10 w-full rounded-md border border-ink-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
  const label = "block text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1";

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100"
        >
          Report a mismatch
        </button>
        {msg && <span className={`text-[13px] font-semibold ${msg.ok ? "text-success-700" : "text-danger-700"}`}>{msg.text}</span>}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="d-month">Month</label>
          <select id="d-month" value={f.month} onChange={set("month")} className={input}>
            {months.map(m => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="d-kind">What is wrong</label>
          <select id="d-kind" value={f.kind} onChange={set("kind")} className={input}>
            {KINDS.map(k => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="d-order">Order number (optional)</label>
          <input id="d-order" value={f.order_no} onChange={set("order_no")} placeholder="TK-1234-5678" className={`${input} font-mono`} />
        </div>
        <div>
          <label className={label} htmlFor="d-amount">TCS you expected, ₹ (optional)</label>
          <input id="d-amount" value={f.claimed_amount} onChange={set("claimed_amount")} inputMode="decimal" className={input} />
        </div>
      </div>
      <div>
        <label className={label} htmlFor="d-desc">Describe it</label>
        <textarea
          id="d-desc"
          value={f.description}
          onChange={set("description")}
          rows={3}
          maxLength={2000}
          placeholder="What does your GSTR-2B or your records show, and what does this page show?"
          className="w-full rounded-md border border-ink-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50">
          {busy ? "Sending…" : "Send report"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-ink-500 hover:underline">
          Cancel
        </button>
        {msg && !msg.ok && <span className="text-[13px] font-semibold text-danger-700">{msg.text}</span>}
      </div>
    </form>
  );
}
