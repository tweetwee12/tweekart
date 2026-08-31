"use client";
import type { ProductVariant } from "@/lib/types";

// Derive attribute names in the order the seller entered them (first variant's
// key order — jsonb round-trips through JSON.parse, which preserves insertion
// order), then the full value set per attribute across all variants.
function attributeSchema(variants: ProductVariant[]): { name: string; values: string[] }[] {
  const order: string[] = [];
  const values = new Map<string, string[]>();
  for (const v of variants) {
    for (const [name, value] of Object.entries(v.attributes)) {
      if (!values.has(name)) {
        order.push(name);
        values.set(name, []);
      }
      const list = values.get(name)!;
      if (!list.includes(value)) list.push(value);
    }
  }
  return order.map(name => ({ name, values: values.get(name)! }));
}

// Best-effort match when a chip click doesn't correspond to an existing
// variant combo: prefer an in-stock variant carrying the clicked value,
// otherwise any variant carrying it, over leaving the picker stuck.
function resolveVariant(
  variants: ProductVariant[],
  current: Record<string, string>,
  attrName: string,
  value: string
): ProductVariant {
  const next = { ...current, [attrName]: value };
  const exact = variants.find(v => Object.entries(next).every(([k, val]) => v.attributes[k] === val));
  if (exact) return exact;
  const inStock = variants.find(v => v.attributes[attrName] === value && v.stock > 0);
  if (inStock) return inStock;
  return variants.find(v => v.attributes[attrName] === value) ?? variants[0];
}

export function VariantPicker({
  variants,
  selected,
  onSelect
}: {
  variants: ProductVariant[];
  selected: ProductVariant;
  onSelect: (variant: ProductVariant) => void;
}) {
  const schema = attributeSchema(variants);
  if (schema.length === 0) return null;

  return (
    <div className="space-y-3.5 mb-4">
      {schema.map(({ name, values }) => (
        <div key={name}>
          <div className="text-xs font-bold text-ink-500 uppercase tracking-wider mb-1.5">
            {name}: <span className="text-ink-900 normal-case font-semibold">{selected.attributes[name]}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {values.map(value => {
              const isSelected = selected.attributes[name] === value;
              const available = variants.some(v => v.attributes[name] === value && v.stock > 0);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => onSelect(resolveVariant(variants, selected.attributes, name, value))}
                  className={`px-3.5 py-2 rounded-md text-sm font-semibold border transition-colors ${
                    isSelected
                      ? "border-orange-500 bg-orange-50 text-orange-700"
                      : available
                      ? "border-ink-300 text-ink-700 hover:border-orange-400"
                      : "border-ink-200 text-ink-400"
                  } ${!available ? "relative" : ""}`}
                  aria-pressed={isSelected}
                >
                  {value}
                  {!available && (
                    <span className="absolute inset-x-1 top-1/2 h-px bg-ink-300 -rotate-6" aria-hidden />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
