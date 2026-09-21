"use client";
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { ProductImage } from "@/features/products/components/ProductImage";
import { PACKAGE_SIZES, billableWeightKg, packageSizeOption } from "@/lib/shipping-package";

type Row = { id: string; name: string; image: string | null; category: string; approval_status: string; visible: boolean };

/**
 * One listing's box size and weight, saved on its own (POST
 * /api/seller/products/[id]/package) — the listing stays live, no re-review.
 * Picking a size fills the box dimensions; "Custom" lets the seller type them.
 */
export function PackageQuickRow({ product }: { product: Row }) {
  const [size, setSize] = useState("");
  const [dims, setDims] = useState({ l: "", w: "", h: "" });
  const [weight, setWeight] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  function pick(value: string) {
    setSize(value);
    setError(null);
    const preset = packageSizeOption(value)?.dims;
    if (preset) setDims({ l: String(preset.length_cm), w: String(preset.width_cm), h: String(preset.height_cm) });
  }

  const n = (s: string) => (s.trim() === "" ? NaN : Number(s));
  const L = n(dims.l), W = n(dims.w), H = n(dims.h), KG = n(weight);
  const complete = !!size && [L, W, H, KG].every(v => Number.isFinite(v) && v > 0);
  const billable = complete ? billableWeightKg(KG, { length_cm: L, width_cm: W, height_cm: H }) : null;

  async function save() {
    if (!complete) return;
    setState("saving");
    setError(null);
    const res = await fetch(`/api/seller/products/${product.id}/package`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        package_size: size,
        package_length_cm: L,
        package_width_cm: W,
        package_height_cm: H,
        package_weight_kg: KG
      })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data.ok) {
      setState("saved");
      return;
    }
    setState("idle");
    const first = data.errors ? Object.values(data.errors)[0] : null;
    setError(typeof first === "string" ? first : "Couldn't save. Check the numbers and try again.");
  }

  if (state === "saved") {
    return (
      <li id={`p-${product.id}`} className="flex items-center gap-3 bg-success-50 border border-ink-200 rounded-xl px-4 py-3 text-[13px]">
        <Check size={16} strokeWidth={2.5} className="text-success-700 shrink-0" />
        <span className="font-semibold text-ink-900 truncate">{product.name}</span>
        <span className="text-success-700 ml-auto shrink-0">
          Saved · {size === "custom" ? `${L}×${W}×${H} cm` : packageSizeOption(size)?.label}, {KG} kg
        </span>
      </li>
    );
  }

  const input = "h-10 px-2.5 border border-ink-300 rounded-md text-sm outline-none focus:border-orange-500 tabular-nums";

  return (
    <li id={`p-${product.id}`} className="bg-white border border-ink-200 rounded-xl p-4 scroll-mt-24">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 shrink-0 rounded-md overflow-hidden border border-ink-200">
          {product.image && <ProductImage src={product.image} alt={product.name} width={44} height={44} className="object-cover w-full h-full" />}
        </div>
        <div className="min-w-0">
          <div className="font-semibold text-ink-900 truncate">{product.name}</div>
          <div className="text-[12px] text-ink-500">
            {product.category}
            {product.approval_status === "pending" ? " · awaiting review" : product.visible ? " · live" : " · hidden"}
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-[1.4fr_1fr]">
        <label className="block">
          <span className="text-[12px] font-semibold text-ink-700">Packed box</span>
          <select value={size} onChange={e => pick(e.target.value)} className={`${input} mt-1 w-full bg-white`}>
            <option value="" disabled>
              Pick a size…
            </option>
            {PACKAGE_SIZES.map(p => (
              <option key={p.value} value={p.value}>
                {p.label}
                {p.dims ? ` — ${p.dims.length_cm}×${p.dims.width_cm}×${p.dims.height_cm} cm` : ""}
              </option>
            ))}
          </select>
          {size && <span className="block mt-1 text-[11px] text-ink-500">{packageSizeOption(size)?.example}</span>}
        </label>
        <label className="block">
          <span className="text-[12px] font-semibold text-ink-700">Packed weight (kg)</span>
          <input
            value={weight}
            onChange={e => setWeight(e.target.value.replace(/[^0-9.]/g, ""))}
            inputMode="decimal"
            placeholder="e.g. 0.5"
            className={`${input} mt-1 w-full`}
          />
        </label>
      </div>

      {size === "custom" && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {(["l", "w", "h"] as const).map(k => (
            <label key={k} className="block">
              <span className="text-[12px] font-semibold text-ink-700">{k === "l" ? "Length" : k === "w" ? "Width" : "Height"} (cm)</span>
              <input
                value={dims[k]}
                onChange={e => setDims(d => ({ ...d, [k]: e.target.value.replace(/[^0-9.]/g, "") }))}
                inputMode="decimal"
                className={`${input} mt-1 w-24`}
              />
            </label>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-ink-500">
          {billable != null
            ? `Courier charges on ${billable} kg${billable > KG ? " (box size counts more than weight)" : ""}.`
            : "Measure the packed box, not the bare product."}
        </span>
        <button
          type="button"
          onClick={save}
          disabled={!complete || state === "saving"}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange disabled:opacity-40 disabled:cursor-not-allowed hover:bg-orange-600"
        >
          {state === "saving" && <Loader2 size={14} className="animate-spin" />}
          Save
        </button>
      </div>
      {error && <p className="mt-2 text-[12px] font-semibold text-danger-700">{error}</p>}
    </li>
  );
}
