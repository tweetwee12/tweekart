"use client";
import { useEffect, useMemo, useState } from "react";
import { Upload, X } from "lucide-react";
import type { ProductVariantDraft } from "../types";
import { imageUploadError } from "@/lib/upload-image-error";
import { ProductImage } from "@/features/products/components/ProductImage";

type Attribute = { name: string; values: string[] };

function variantKey(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join("|");
}

// Cartesian product of each attribute's selected values, e.g.
// {Color:[Red,Blue], Size:[M]} -> [{Color:Red,Size:M}, {Color:Blue,Size:M}].
function cartesian(selected: Record<string, string[]>, order: string[]): Array<Record<string, string>> {
  return order.reduce<Array<Record<string, string>>>(
    (acc, name) => {
      const values = selected[name] ?? [];
      if (values.length === 0) return [];
      return acc.flatMap(combo => values.map(v => ({ ...combo, [name]: v })));
    },
    [{}]
  );
}

export function VariantBuilder({
  attributes,
  variants,
  onChange,
  uploadUrl,
  error,
  preselect
}: {
  attributes: Attribute[];
  variants: ProductVariantDraft[];
  onChange: (variants: ProductVariantDraft[]) => void;
  uploadUrl: string;
  error?: string;
  /**
   * Attribute names whose values are all switched on from the start, with no
   * chip row rendered. For a list the seller authored themselves (custom
   * apparel sizes), the list IS the selection — asking them to tick back
   * through what they just typed is a second copy of the same answer.
   */
  preselect?: string[];
}) {
  const order = useMemo(() => attributes.map(a => a.name), [attributes]);

  const [selected, setSelected] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const a of attributes) {
      if (preselect?.includes(a.name)) {
        init[a.name] = [...a.values];
        continue;
      }
      const chosen = new Set(variants.map(v => v.attributes[a.name]).filter(Boolean));
      init[a.name] = a.values.filter(v => chosen.has(v));
    }
    return init;
  });

  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  // Regenerate the variant list whenever selected values change: keep
  // existing data for combinations that still exist, add blank rows for new
  // ones, drop rows for combinations no longer selected.
  useEffect(() => {
    const combos = cartesian(selected, order);
    const byKey = new Map(variants.map(v => [variantKey(v.attributes), v]));
    const next = combos.map(attrs => {
      const key = variantKey(attrs);
      return byKey.get(key) ?? { attributes: attrs, sku: "", price: null, mrp: null, stock: 0, images: [] };
    });
    // Only update if the set of keys actually changed — avoids an infinite
    // loop (this effect both reads and writes `variants` via the parent).
    const nextKeys = next.map(v => variantKey(v.attributes)).sort().join(",");
    const curKeys = variants.map(v => variantKey(v.attributes)).sort().join(",");
    if (nextKeys !== curKeys) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, order]);

  function toggleValue(attrName: string, value: string) {
    const scale = attributes.find(a => a.name === attrName)?.values ?? [];
    setSelected(s => {
      const cur = s[attrName] ?? [];
      const next = cur.includes(value) ? cur.filter(v => v !== value) : [...cur, value];
      // Re-ordered to the attribute's own order rather than appended. Variant
      // rows are written in this order and the product page reads them back in
      // it, so tapping L then S then M would otherwise show a buyer a size run
      // reading "L S M".
      return { ...s, [attrName]: scale.filter(v => next.includes(v)) };
    });
  }

  // A seller who stocks a full size run shouldn't tap nineteen chips to say so
  // — the kids age scale alone is that long.
  function setAllValues(attrName: string, values: string[]) {
    setSelected(s => ({ ...s, [attrName]: values }));
  }

  function updateVariant(key: string, patch: Partial<ProductVariantDraft>) {
    onChange(variants.map(v => (variantKey(v.attributes) === key ? { ...v, ...patch } : v)));
  }

  async function uploadVariantImage(key: string, file: File) {
    setUploadingKey(key);
    try {
      const r1 = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      });
      const sig = await r1.json().catch(() => ({}));
      if (!sig.ok) {
        alert(imageUploadError(r1.status, sig.reason, "image"));
        return;
      }
      const put = await fetch(sig.upload_url, { method: "PUT", headers: { "Content-Type": sig.content_type }, body: file });
      if (!put.ok) {
        alert("Upload failed. Please try again.");
        return;
      }
      const v = variants.find(v => variantKey(v.attributes) === key);
      if (v) updateVariant(key, { images: [...v.images, sig.public_url] });
    } finally {
      setUploadingKey(null);
    }
  }

  if (attributes.length === 0) return null;

  return (
    <div className="col-span-2 space-y-4">
      {attributes.map(a => {
        if (preselect?.includes(a.name)) return null;
        const chosen = selected[a.name] ?? [];
        const allChosen = a.values.length > 0 && chosen.length === a.values.length;
        return (
          <div key={a.name}>
            <div className="flex items-baseline justify-between gap-3 mb-1.5">
              <div className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
                {a.name}
                {chosen.length > 0 && (
                  <span className="ml-1.5 font-semibold normal-case tracking-normal text-ink-500">
                    {chosen.length} of {a.values.length} selected
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAllValues(a.name, allChosen ? [] : [...a.values])}
                className="text-[11px] font-bold uppercase tracking-wider text-orange-600 hover:text-orange-700 shrink-0"
              >
                {allChosen ? "Clear" : "Select all"}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {a.values.map(v => {
                const active = chosen.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => toggleValue(a.name, v)}
                    aria-pressed={active}
                    className={`h-8 px-3 rounded-pill text-[13px] font-semibold border ${
                      active ? "border-orange-500 bg-orange-50 text-orange-700" : "border-ink-200 text-ink-700 hover:bg-ink-100"
                    }`}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {error && <p className="text-danger-700 text-xs font-semibold">{error}</p>}

      {/* Six columns don't fit a phone, and the price fields are the last two —
          without the horizontal scroll a seller on mobile cannot reach them. */}
      {variants.length > 0 && (
        <div className="border border-ink-200 rounded-md overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead className="bg-ink-100 text-[11px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left px-3 py-2">Variant</th>
                <th className="text-left px-3 py-2">Image (optional)</th>
                <th className="text-left px-3 py-2 w-28">Stock</th>
                <th className="text-left px-3 py-2 w-32">SKU (optional)</th>
                <th className="text-left px-3 py-2 w-36">Price</th>
                <th className="text-left px-3 py-2 w-36">MRP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {variants.map(v => {
                const key = variantKey(v.attributes);
                return (
                  <tr key={key}>
                    <td className="px-3 py-2 font-semibold whitespace-nowrap">
                      {Object.entries(v.attributes).map(([k, val]) => `${k}: ${val}`).join(" · ")}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        {v.images.map((url, i) => (
                          <div key={url} className="relative w-10 h-10 rounded border border-ink-200 overflow-hidden shrink-0">
                            <ProductImage src={url} alt="" width={40} height={40} fill className="object-cover" />
                            <button
                              type="button"
                              onClick={() => updateVariant(key, { images: v.images.filter((_, idx) => idx !== i) })}
                              className="absolute top-0 right-0 w-4 h-4 bg-white/90 flex items-center justify-center text-ink-600 hover:text-danger-700"
                              aria-label="Remove image"
                            >
                              <X size={10} strokeWidth={2} />
                            </button>
                          </div>
                        ))}
                        <label className="w-10 h-10 rounded border border-dashed border-ink-300 flex items-center justify-center cursor-pointer hover:border-orange-500 text-ink-500 hover:text-orange-600 shrink-0">
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={e => {
                              const f = e.target.files?.[0];
                              if (f) void uploadVariantImage(key, f);
                              e.currentTarget.value = "";
                            }}
                          />
                          <Upload size={14} strokeWidth={1.75} className={uploadingKey === key ? "animate-pulse" : ""} />
                        </label>
                        {v.images.length === 0 && (
                          <span className="text-[11px] text-ink-500 whitespace-nowrap">Uses listing photos</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        value={v.stock}
                        onChange={e => updateVariant(key, { stock: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-full h-9 px-2 rounded border border-ink-200 text-sm outline-none focus:border-orange-500"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        value={v.sku ?? ""}
                        onChange={e => updateVariant(key, { sku: e.target.value })}
                        className="w-full h-9 px-2 rounded border border-ink-200 text-sm outline-none focus:border-orange-500"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        placeholder="Same as base"
                        value={v.price ?? ""}
                        onChange={e => updateVariant(key, { price: e.target.value === "" ? null : Number(e.target.value) })}
                        className="w-full h-9 px-2 rounded border border-ink-200 text-sm outline-none focus:border-orange-500"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        placeholder="Same as base"
                        value={v.mrp ?? ""}
                        onChange={e => updateVariant(key, { mrp: e.target.value === "" ? null : Number(e.target.value) })}
                        className="w-full h-9 px-2 rounded border border-ink-200 text-sm outline-none focus:border-orange-500"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-ink-500">
        Every row needs its own stock count. A photo is only worth adding where the option actually looks different —
        one colour against another. Sizes of the same thing share the listing photos.
      </p>
      <p className="text-[11px] text-ink-500">
        <b className="text-ink-600">Price and MRP are per option.</b> Leave them blank and the option sells at the
        listing price you set below. Fill them in where an option genuinely costs more or less — a 2XL kurti, a bigger
        pack — and buyers see that price under the option on the product page, and pay it at checkout.
      </p>
    </div>
  );
}
