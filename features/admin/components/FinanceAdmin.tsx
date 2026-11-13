"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { inr } from "@/features/finance/format";

// Admin → Finance, the interactive parts: payout run and queue, rates and
// fee rules, and balance adjustments. Every change goes through an audited
// /api/admin/finance route; money is only ever moved by the ledger functions
// of migration 083.

const FIELD = "w-full rounded-md border border-ink-200 px-3 py-2 text-sm focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100";
const LABEL = "text-[11px] font-bold uppercase tracking-wider text-ink-600";
const BTN = "h-9 px-3 inline-flex items-center gap-1.5 rounded-md text-sm font-bold disabled:opacity-50";

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok && data.ok === true, data };
}

const REASONS: Record<string, string> = {
  not_yet_eligible: "The seller's balance does not cover this payout yet.",
  already_paid: "Already paid.",
  utr_required: "Enter the bank's UTR (6–40 letters or digits).",
  not_found: "Payout not found."
};

export function GeneratePayoutsButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!confirm("Settle every parcel past its return window and create payouts for sellers whose available balance reaches the minimum?")) return;
          setBusy(true);
          setMsg(null);
          const r = await post("/api/admin/finance/payouts/generate", {});
          setBusy(false);
          setMsg(r.ok ? `${r.data.created} payout${r.data.created === 1 ? "" : "s"} created.` : "Could not generate payouts.");
          router.refresh();
        }}
        className={`${BTN} bg-orange-500 text-white hover:bg-orange-600`}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} strokeWidth={2} />} Generate payouts
      </button>
      {msg && <span className="text-[13px] font-semibold text-ink-700">{msg}</span>}
    </div>
  );
}

type PayoutRow = {
  id: string;
  seller_name: string | null;
  seller_code: string | null;
  net: number;
  status: string;
  utr: string | null;
  paid_at: string | null;
  created_at: string;
  balance: number;
  bank: { beneficiary_name: string; account_number: string; ifsc: string; bank_name: string } | null;
};

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export function PayoutQueue({ rows }: { rows: PayoutRow[] }) {
  const router = useRouter();
  const [utr, setUtr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});

  async function act(id: string, action: "process" | "mark_paid") {
    setBusy(id);
    setErr(e => ({ ...e, [id]: "" }));
    const r = await post(`/api/admin/payouts/${id}/decide`, { action, utr: utr[id] ?? "" });
    setBusy(null);
    if (!r.ok) setErr(e => ({ ...e, [id]: REASONS[String(r.data.reason)] ?? "Could not update." }));
    router.refresh();
  }

  if (rows.length === 0) return <p className="text-sm text-ink-500">No payouts yet. Generate them once parcels have cleared their return window.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
          <tr>
            <th className="text-left pb-2">Seller</th>
            <th className="text-left pb-2 pl-3">Pay to</th>
            <th className="text-right pb-2 pl-3">Amount</th>
            <th className="text-left pb-2 pl-3">Status</th>
            <th className="text-left pb-2 pl-3">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100 align-top">
          {rows.map(r => (
            <tr key={r.id}>
              <td className="py-2">
                <div className="font-semibold">{r.seller_name ?? "—"}</div>
                <div className="text-[11px] text-ink-500">
                  {r.seller_code ?? ""} · created {day.format(new Date(r.created_at))} · balance {inr(r.balance)}
                </div>
              </td>
              <td className="py-2 pl-3 text-[12px]">
                {r.bank ? (
                  <>
                    <div className="font-semibold">{r.bank.beneficiary_name}</div>
                    <div className="font-mono">{r.bank.account_number} · {r.bank.ifsc}</div>
                    <div className="text-ink-500">{r.bank.bank_name}</div>
                  </>
                ) : (
                  <span className="text-danger-700 font-semibold">No bank account</span>
                )}
              </td>
              <td className="py-2 pl-3 text-right tabular-nums font-bold">{inr(r.net)}</td>
              <td className="py-2 pl-3">
                {r.status === "paid" ? (
                  <span className="text-success-700 font-semibold">
                    Paid {r.paid_at ? day.format(new Date(r.paid_at)) : ""} <span className="font-mono text-[11px] text-ink-600">{r.utr}</span>
                  </span>
                ) : (
                  <span className="font-semibold capitalize">{r.status === "payable" ? "Approved" : r.status}</span>
                )}
              </td>
              <td className="py-2 pl-3">
                {r.status !== "paid" && (
                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === "payable" && (
                      <button type="button" disabled={busy === r.id} onClick={() => act(r.id, "process")} className={`${BTN} border border-ink-300 hover:bg-ink-100`}>
                        Mark processing
                      </button>
                    )}
                    <input
                      className="h-9 w-40 rounded-md border border-ink-200 px-2 text-[13px] font-mono"
                      placeholder="UTR"
                      value={utr[r.id] ?? ""}
                      onChange={e => setUtr(u => ({ ...u, [r.id]: e.target.value.trim() }))}
                    />
                    <button
                      type="button"
                      disabled={busy === r.id || !utr[r.id]}
                      onClick={() => {
                        if (confirm(`Record ${inr(r.net)} as paid with UTR ${utr[r.id]}? This debits the seller's balance.`)) void act(r.id, "mark_paid");
                      }}
                      className={`${BTN} bg-navy-800 text-white hover:bg-navy-900`}
                    >
                      {busy === r.id && <Loader2 size={12} className="animate-spin" />} Mark paid
                    </button>
                  </div>
                )}
                {err[r.id] && <div className="text-[12px] text-danger-700 font-semibold mt-1">{err[r.id]}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Settings = {
  product_gst_pct: number;
  commission_basis: "exclusive" | "inclusive";
  fee_gst_pct: number;
  tds_pct: number;
  tds_no_pan_pct: number;
  tds_exempt_threshold: number;
  tcs_pct: number;
  settlement_hold_days: number;
  min_payout: number;
  seller_pays_delivery: boolean;
};

const SETTING_FIELDS: Array<{ key: keyof Settings; label: string; hint: string; step: string }> = [
  { key: "fee_gst_pct", label: "GST on commission & fees (%)", hint: "Charged on Tweekart's service; input credit for GST-registered sellers.", step: "0.01" },
  { key: "tds_pct", label: "Income-tax TDS, 194-O (%)", hint: "On the value excl. GST, when the seller has a PAN.", step: "0.001" },
  { key: "tds_no_pan_pct", label: "TDS without PAN (%)", hint: "Section 206AA rate.", step: "0.001" },
  { key: "tds_exempt_threshold", label: "TDS-free sales a year, individuals/HUF (₹)", hint: "No TDS while a seller with a PAN stays within it (excl. GST). Crossing it deducts the year's skipped TDS. 0 = off.", step: "1" },
  { key: "tcs_pct", label: "GST TCS (%)", hint: "Section 52; stamped on each parcel.", step: "0.001" },
  { key: "product_gst_pct", label: "Product GST in prices (%)", hint: "Used to take GST out of GST-inclusive prices.", step: "0.01" },
  { key: "settlement_hold_days", label: "Return window hold (days)", hint: "At least this long after delivery before money reaches the balance — longer when the order's return window is.", step: "1" },
  { key: "min_payout", label: "Minimum payout (₹)", hint: "Smaller balances roll into the next run.", step: "1" }
];

export function FinanceSettingsForm({ settings }: { settings: Settings }) {
  const router = useRouter();
  const [v, setV] = useState<Settings>(settings);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = JSON.stringify(v) !== JSON.stringify(settings);

  async function save() {
    const flip = v.seller_pays_delivery !== settings.seller_pays_delivery;
    const note = flip
      ? v.seller_pays_delivery
        ? " Every listing switches to SELLER pays delivery: buyers see free delivery and the courier rate is cut from the seller's sale."
        : " Every listing switches to BUYER pays delivery at checkout."
      : "";
    if (!confirm(`Save these rates? They apply to orders placed from now on; existing orders keep the rates they were placed under.${note}`)) return;
    setBusy(true);
    setErrors({});
    const r = await post("/api/admin/finance/settings", v);
    setBusy(false);
    if (!r.ok) setErrors((r.data.errors as Record<string, string>) ?? {});
    setMsg(r.ok ? "Saved." : "Not saved — check the fields.");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <label className="flex items-start gap-3 rounded-lg border border-ink-200 p-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-orange-500"
          checked={v.seller_pays_delivery}
          onChange={e => setV({ ...v, seller_pays_delivery: e.target.checked })}
        />
        <span>
          <span className="text-sm font-bold text-ink-900">Seller pays delivery</span>
          <span className="block text-[12px] text-ink-600">
            On: buyers see free delivery and the courier rate is cut from the seller&apos;s sale price. Off: buyers pay delivery at checkout.
          </span>
        </span>
      </label>
      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
        <label className="block">
          <span className={LABEL}>Commission (platform charge) on</span>
          <select className={`${FIELD} mt-1`} value={v.commission_basis} onChange={e => setV({ ...v, commission_basis: e.target.value as Settings["commission_basis"] })}>
            <option value="exclusive">Value excl. GST</option>
            <option value="inclusive">Price incl. GST</option>
          </select>
          <span className="text-[11px] text-ink-500">
            The % per category is set in{" "}
            <Link href="/admin/categories" className="underline">
              Categories
            </Link>
            .
          </span>
        </label>
        {SETTING_FIELDS.map(f => (
          <label key={f.key} className="block">
            <span className={LABEL}>{f.label}</span>
            <input
              type="number"
              step={f.step}
              className={`${FIELD} mt-1 tabular-nums`}
              value={String(v[f.key])}
              onChange={e => setV({ ...v, [f.key]: Number(e.target.value) })}
            />
            <span className={`text-[11px] ${errors[f.key] ? "text-danger-700 font-semibold" : "text-ink-500"}`}>{errors[f.key] ?? f.hint}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={!dirty || busy} onClick={save} className={`${BTN} bg-navy-800 text-white hover:bg-navy-900`}>
          {busy && <Loader2 size={12} className="animate-spin" />} Save rates
        </button>
        {msg && <span className="text-[13px] font-semibold text-ink-700">{msg}</span>}
      </div>
      <p className="text-[11px] text-ink-500">Tax rates change with notifications and budgets — have your CA confirm them. Every change is audit-logged.</p>
    </div>
  );
}

type FeeRule = { id: string; label: string; category_id: string | null; basis: "per_item" | "per_parcel"; amount: number; active: boolean; effective_from: string; effective_to: string | null };

export function FeeRules({ rules, categories }: { rules: FeeRule[]; categories: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [basis, setBasis] = useState<"per_item" | "per_parcel">("per_item");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const catName = new Map(categories.map(c => [c.id, c.name]));

  async function create() {
    setBusy(true);
    setErrors({});
    const r = await post("/api/admin/finance/fee-rules", { action: "create", label, basis, amount: Number(amount), category_id: category || null });
    setBusy(false);
    if (!r.ok) {
      setErrors((r.data.errors as Record<string, string>) ?? { label: "Could not save" });
      return;
    }
    setLabel("");
    setAmount("");
    router.refresh();
  }

  async function end(id: string) {
    if (!confirm("Stop charging this fee from now? Orders already placed keep it.")) return;
    await post("/api/admin/finance/fee-rules", { action: "end", id });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {rules.length === 0 ? (
        <p className="text-sm text-ink-500">No platform fee — sellers pay commission only.</p>
      ) : (
        <ul className="divide-y divide-ink-100 text-sm">
          {rules.map(r => (
            <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <span>
                <b>{r.label}</b> · {inr(r.amount)} {r.basis === "per_item" ? "per item" : "per parcel"} · {r.category_id ? catName.get(r.category_id) ?? "one category" : "all categories"}
                {!r.active && <span className="text-ink-500"> · ended</span>}
              </span>
              {r.active && (
                <button type="button" onClick={() => end(r.id)} className={`${BTN} border border-ink-300 hover:bg-ink-100`}>
                  Stop
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2 items-start">
        <div>
          <input className={FIELD} placeholder="Label, e.g. Closing fee" value={label} onChange={e => setLabel(e.target.value)} />
          {errors.label && <div className="text-[11px] text-danger-700 font-semibold">{errors.label}</div>}
        </div>
        <select className={FIELD} value={basis} onChange={e => setBasis(e.target.value as typeof basis)}>
          <option value="per_item">Per item</option>
          <option value="per_parcel">Per parcel</option>
        </select>
        <div>
          <input className={FIELD} type="number" min={0} step="0.01" placeholder="₹" value={amount} onChange={e => setAmount(e.target.value)} />
          {errors.amount && <div className="text-[11px] text-danger-700 font-semibold">{errors.amount}</div>}
        </div>
        <select className={FIELD} value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button type="button" disabled={busy || !label || amount === ""} onClick={create} className={`${BTN} bg-navy-800 text-white hover:bg-navy-900 justify-center`}>
          Add fee
        </button>
      </div>
      <p className="text-[11px] text-ink-500">GST on fees applies on top. A fee applies to orders placed after it is added.</p>
    </div>
  );
}

export function AdjustmentForm({ sellers }: { sellers: Array<{ user_id: string; business_name: string | null; seller_code: string | null }> }) {
  const router = useRouter();
  const [seller, setSeller] = useState("");
  const [direction, setDirection] = useState<"debit" | "credit">("debit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  async function submit() {
    const signed = (direction === "debit" ? -1 : 1) * Number(amount);
    const name = sellers.find(s => s.user_id === seller)?.business_name ?? "this seller";
    if (!confirm(`${direction === "debit" ? "Deduct" : "Credit"} ${inr(Math.abs(signed))} ${direction === "debit" ? "from" : "to"} ${name}? This is posted to the ledger and cannot be edited — only reversed.`)) return;
    setBusy(true);
    setErrors({});
    setMsg(null);
    const r = await post("/api/admin/finance/adjustments", { seller_id: seller, amount: signed, reason, reference });
    setBusy(false);
    if (!r.ok) {
      setErrors((r.data.errors as Record<string, string>) ?? {});
      return;
    }
    setMsg("Posted. The seller sees it in their statement.");
    setAmount("");
    setReason("");
    setReference("");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <span className={LABEL}>Seller</span>
          <select className={`${FIELD} mt-1`} value={seller} onChange={e => setSeller(e.target.value)}>
            <option value="">Choose…</option>
            {sellers.map(s => (
              <option key={s.user_id} value={s.user_id}>
                {s.business_name ?? s.user_id.slice(0, 8)} {s.seller_code ? `(${s.seller_code})` : ""}
              </option>
            ))}
          </select>
          {errors.seller_id && <span className="text-[11px] text-danger-700 font-semibold">{errors.seller_id}</span>}
        </label>
        <label className="block">
          <span className={LABEL}>Type</span>
          <select className={`${FIELD} mt-1`} value={direction} onChange={e => setDirection(e.target.value as typeof direction)}>
            <option value="debit">Deduct (claim, recovery)</option>
            <option value="credit">Credit (refund to seller, goodwill)</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Amount (₹)</span>
          <input className={`${FIELD} mt-1`} type="number" min={0} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} />
          {errors.amount && <span className="text-[11px] text-danger-700 font-semibold">{errors.amount}</span>}
        </label>
        <label className="block">
          <span className={LABEL}>Reference (order no., return id)</span>
          <input className={`${FIELD} mt-1`} value={reference} onChange={e => setReference(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className={LABEL}>Reason — the seller sees this</span>
        <input className={`${FIELD} mt-1`} value={reason} onChange={e => setReason(e.target.value)} placeholder="Damaged item claim on TK-1234-5678, courier report attached" />
        {errors.reason && <span className="text-[11px] text-danger-700 font-semibold">{errors.reason}</span>}
      </label>
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy || !seller || !amount || !reason} onClick={submit} className={`${BTN} bg-navy-800 text-white hover:bg-navy-900`}>
          {busy && <Loader2 size={12} className="animate-spin" />} Post adjustment
        </button>
        {msg && <span className="text-[13px] font-semibold text-success-700">{msg}</span>}
      </div>
    </div>
  );
}
