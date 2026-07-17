"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Check } from "lucide-react";
import { validateTierLadder, type SellerB2BProduct } from "../types";

type Row = { key: string; label: string; min_qty: string; max_qty: string; unit_price: string };

let keySeq = 0;
const newKey = () => `t${keySeq++}`;

const toRows = (product: SellerB2BProduct): Row[] =>
  product.tiers.map(t => ({
    key: newKey(),
    label: t.label,
    min_qty: String(t.min_qty),
    max_qty: t.max_qty == null ? "" : String(t.max_qty),
    unit_price: String(t.unit_price)
  }));

const cell = "h-9 px-2 rounded-md border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";

export function TierEditor({ product, suspended }: { product: SellerB2BProduct; suspended: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => toRows(product));
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const update = (key: string, field: keyof Row, value: string) => {
    setSaved(false);
    setRows(rs => rs.map(r => (r.key === key ? { ...r, [field]: value } : r)));
  };
  const addRow = () => {
    setSaved(false);
    setRows(rs => [...rs, { key: newKey(), label: "", min_qty: "", max_qty: "", unit_price: "" }]);
  };
  const removeRow = (key: string) => {
    setSaved(false);
    setRows(rs => rs.filter(r => r.key !== key));
  };

  async function save() {
    setErrors([]);
    setSaved(false);
    const tiers = rows.map(r => ({
      label: r.label,
      min_qty: Number(r.min_qty),
      max_qty: r.max_qty.trim() === "" ? null : Number(r.max_qty),
      unit_price: Number(r.unit_price)
    }));
    const check = validateTierLadder(tiers);
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setPending(true);
    const res = await fetch(`/api/seller/products/${product.id}/tiers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tiers })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(false);
    if (!data.ok) {
      setErrors(
        data.errors ?? [data.reason === "not_b2b" ? "This product is no longer sold as B2B." : "Couldn't save pricing."]
      );
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-ink-500">
            <tr>
              <th className="text-left font-bold pb-1 px-1">Label</th>
              <th className="text-left font-bold pb-1 px-1">Min qty</th>
              <th className="text-left font-bold pb-1 px-1">Max qty</th>
              <th className="text-left font-bold pb-1 px-1">Unit price (₹)</th>
              <th className="pb-1 px-1"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-ink-500 text-[13px] py-2 px-1">
                  No B2B tiers — this product has no bulk pricing yet.
                </td>
              </tr>
            ) : (
              rows.map(r => (
                <tr key={r.key}>
                  <td className="py-1 px-1">
                    <input
                      className={`${cell} w-24`}
                      value={r.label}
                      placeholder="10–24"
                      aria-label="Tier label"
                      onChange={e => update(r.key, "label", e.target.value)}
                    />
                  </td>
                  <td className="py-1 px-1">
                    <input
                      className={`${cell} w-20`}
                      type="number"
                      min={1}
                      value={r.min_qty}
                      aria-label="Minimum quantity"
                      onChange={e => update(r.key, "min_qty", e.target.value)}
                    />
                  </td>
                  <td className="py-1 px-1">
                    <input
                      className={`${cell} w-20`}
                      type="number"
                      min={1}
                      value={r.max_qty}
                      placeholder="∞"
                      aria-label="Maximum quantity (blank for unlimited)"
                      onChange={e => update(r.key, "max_qty", e.target.value)}
                    />
                  </td>
                  <td className="py-1 px-1">
                    <input
                      className={`${cell} w-28`}
                      type="number"
                      min={0}
                      value={r.unit_price}
                      aria-label="Unit price in rupees"
                      onChange={e => update(r.key, "unit_price", e.target.value)}
                    />
                  </td>
                  <td className="py-1 px-1">
                    <button
                      type="button"
                      onClick={() => removeRow(r.key)}
                      aria-label="Remove tier"
                      className="text-ink-400 hover:text-danger-700 p-1"
                    >
                      <Trash2 size={16} strokeWidth={1.75} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {errors.length > 0 && (
        <ul className="text-[13px] text-danger-700 bg-danger-50 rounded-md px-3 py-2 space-y-0.5">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-ink-200 text-[13px] font-semibold text-ink-700 hover:bg-ink-100"
        >
          <Plus size={15} strokeWidth={2} /> Add tier
        </button>
        <button
          type="button"
          onClick={save}
          disabled={suspended || pending}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
        >
          {pending ? "Saving…" : "Save pricing"}
        </button>
        {saved && (
          <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-success-700">
            <Check size={15} strokeWidth={2.5} /> Saved
          </span>
        )}
      </div>
    </div>
  );
}
