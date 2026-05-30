"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Power, Trash2, Loader2 } from "lucide-react";
import { rupees } from "@/lib/format";
import type { AdminCouponRow, CouponKind } from "@/features/admin/server";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

export function CouponManager({ coupons }: { coupons: AdminCouponRow[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Create form state
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<CouponKind>("percent");
  const [value, setValue] = useState("");
  const [minSubtotal, setMinSubtotal] = useState("");
  const [maxDiscount, setMaxDiscount] = useState("");
  const [validTo, setValidTo] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);

  function resetForm() {
    setCode(""); setKind("percent"); setValue(""); setMinSubtotal("");
    setMaxDiscount(""); setValidTo(""); setUsageLimit(""); setPerUserLimit("1");
    setFirstOrderOnly(false);
  }

  async function create() {
    setCreating(true);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code,
          kind,
          value: kind === "free_shipping" ? 0 : Number(value),
          min_subtotal: Number(minSubtotal || 0),
          max_discount: maxDiscount || null,
          valid_to: validTo || null,
          usage_limit: usageLimit || null,
          per_user_limit: Number(perUserLimit || 1),
          first_order_only: firstOrderOnly
        })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        alert(`Failed: ${out.reason ?? res.statusText}`);
      } else {
        resetForm();
        startTransition(() => router.refresh());
      }
    } finally {
      setCreating(false);
    }
  }

  async function toggle(id: string, active: boolean) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/coupons/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: !active })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) alert(`Failed: ${out.reason ?? res.statusText}`);
      else startTransition(() => router.refresh());
    } finally { setBusyId(null); }
  }

  async function del(id: string, code: string) {
    if (!confirm(`Delete coupon ${code}? This cannot be undone.`)) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/coupons/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) alert(`Failed: ${out.reason ?? res.statusText}`);
      else startTransition(() => router.refresh());
    } finally { setBusyId(null); }
  }

  const statusBadge = (c: AdminCouponRow) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
      c.active ? "bg-success-50 text-success-700" : "bg-ink-100 text-ink-600"
    }`}>
      {c.active ? "active" : "disabled"}
    </span>
  );

  const actionsCell = (c: AdminCouponRow) => {
    if (busyId === c.id) return <Loader2 size={16} className="inline-block animate-spin text-ink-500" />;
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => toggle(c.id, c.active)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100"
          title={c.active ? "Disable" : "Enable"}
        >
          <Power size={14} strokeWidth={2} />
          {c.active ? "Disable" : "Enable"}
        </button>
        <button
          type="button"
          onClick={() => del(c.id, c.code)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50"
          title="Delete"
        >
          <Trash2 size={14} strokeWidth={2} />
        </button>
      </div>
    );
  };

  const discountLabelOf = (c: AdminCouponRow) =>
    c.kind === "percent" ? `${c.value}% off${c.max_discount ? ` (max ${rupees(c.max_discount)})` : ""}` :
    c.kind === "flat" ? `${rupees(c.value)} off` : "Free shipping";

  const usageOf = (c: AdminCouponRow) => (c.usage_limit ? `${c.redemptions} / ${c.usage_limit}` : `${c.redemptions} / ∞`);

  return (
    <div className="space-y-5">
      {/* Create form */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-lg flex items-center gap-2">
          <Plus size={18} strokeWidth={1.75} className="text-orange-600" />
          New coupon
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          <Field label="Code">
            <input
              type="text"
              value={code}
              onChange={e => setCode(e.target.value.toUpperCase())}
              placeholder="WELCOME10"
              className="input"
            />
          </Field>
          <Field label="Kind">
            <select value={kind} onChange={e => setKind(e.target.value as CouponKind)} className="input">
              <option value="percent">Percent off</option>
              <option value="flat">Flat ₹ off</option>
              <option value="free_shipping">Free shipping</option>
            </select>
          </Field>
          <Field label={kind === "percent" ? "Percent (1–100)" : kind === "flat" ? "Amount in paise" : "Value"}>
            <input
              type="number"
              value={kind === "free_shipping" ? "0" : value}
              onChange={e => setValue(e.target.value)}
              disabled={kind === "free_shipping"}
              placeholder={kind === "percent" ? "10" : "5000"}
              className="input"
            />
          </Field>
          <Field label="Min subtotal (paise)">
            <input type="number" value={minSubtotal} onChange={e => setMinSubtotal(e.target.value)} placeholder="0" className="input" />
          </Field>
          <Field label="Max discount (paise, percent only)">
            <input type="number" value={maxDiscount} onChange={e => setMaxDiscount(e.target.value)} placeholder="optional" className="input" disabled={kind !== "percent"} />
          </Field>
          <Field label="Valid until">
            <input type="datetime-local" value={validTo} onChange={e => setValidTo(e.target.value)} className="input" />
          </Field>
          <Field label="Total usage limit">
            <input type="number" value={usageLimit} onChange={e => setUsageLimit(e.target.value)} placeholder="unlimited" className="input" />
          </Field>
          <Field label="Per-user limit">
            <input type="number" value={perUserLimit} onChange={e => setPerUserLimit(e.target.value)} className="input" />
          </Field>
          <Field label="First order only">
            <label className="flex items-center gap-2 h-10">
              <input
                type="checkbox"
                checked={firstOrderOnly}
                onChange={e => setFirstOrderOnly(e.target.checked)}
                className="w-4 h-4 accent-orange-500"
              />
              <span className="text-sm text-ink-700">Restrict to new customers</span>
            </label>
          </Field>
        </div>
        <div className="flex justify-end mt-4">
          <button
            type="button"
            disabled={creating || !code || (kind !== "free_shipping" && !value)}
            onClick={create}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} strokeWidth={2} />}
            Create coupon
          </button>
        </div>
      </section>

      {/* Table */}
      {coupons.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          No coupons yet.
        </div>
      ) : (
        <>
        {/* Mobile: stacked cards */}
        <DataCardList>
          {coupons.map(c => (
            <DataCard key={`m-${c.id}`}>
              <DataCardHeader trailing={statusBadge(c)}>
                <div className="font-bold font-mono">{c.code}</div>
                <div className="text-[11px] text-ink-500">{c.kind}</div>
              </DataCardHeader>
              <DataCardRow label="Discount">{discountLabelOf(c)}</DataCardRow>
              <DataCardRow label="Rules">
                <div className="text-right">
                  {c.min_subtotal > 0 && <div>Min {rupees(c.min_subtotal)}</div>}
                  <div>Per user: {c.per_user_limit}</div>
                  {c.first_order_only && <div className="text-orange-700">First order only</div>}
                </div>
              </DataCardRow>
              <DataCardRow label="Validity">
                <div className="text-right">
                  <div>{c.valid_to ? `To ${new Date(c.valid_to).toLocaleDateString("en-IN")}` : "No end"}</div>
                </div>
              </DataCardRow>
              <DataCardRow label="Used"><span className="font-semibold tabular-nums">{usageOf(c)}</span></DataCardRow>
              <DataCardActions>{actionsCell(c)}</DataCardActions>
            </DataCard>
          ))}
        </DataCardList>

        {/* Desktop: table */}
        <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-2.5">Code</th>
                <th className="text-left px-4 py-2.5">Discount</th>
                <th className="text-left px-4 py-2.5">Rules</th>
                <th className="text-left px-4 py-2.5">Validity</th>
                <th className="text-left px-4 py-2.5">Used</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-right px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {coupons.map(c => {
                const busy = busyId === c.id;
                return (
                  <tr key={c.id} className={busy ? "opacity-50" : ""}>
                    <td className="px-4 py-3">
                      <div className="font-bold font-mono">{c.code}</div>
                      <div className="text-[11px] text-ink-500">{c.kind}</div>
                    </td>
                    <td className="px-4 py-3 text-[13px]">{discountLabelOf(c)}</td>
                    <td className="px-4 py-3 text-[12px] text-ink-700">
                      {c.min_subtotal > 0 && <div>Min {rupees(c.min_subtotal)}</div>}
                      <div>Per user: {c.per_user_limit}</div>
                      {c.first_order_only && <div className="text-orange-700">First order only</div>}
                    </td>
                    <td className="px-4 py-3 text-[12px] text-ink-700">
                      <div>{c.valid_from ? `From ${new Date(c.valid_from).toLocaleDateString("en-IN")}` : "From any time"}</div>
                      <div>{c.valid_to ? `To ${new Date(c.valid_to).toLocaleDateString("en-IN")}` : "No end"}</div>
                    </td>
                    <td className="px-4 py-3 text-[13px] font-semibold tabular-nums">{usageOf(c)}</td>
                    <td className="px-4 py-3">{statusBadge(c)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end">{actionsCell(c)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      <style>{`
        .input {
          width: 100%; height: 40px; padding: 0 12px;
          border: 1px solid var(--tk-ink-200, #e5e7eb); border-radius: 6px;
          font-size: 13px; outline: none; background: white;
        }
        .input:focus { border-color: var(--tk-orange-500, #FF7A0F); }
        .input:disabled { background: var(--tk-ink-100, #f4f4f5); cursor: not-allowed; }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">{label}</div>
      {children}
    </label>
  );
}
