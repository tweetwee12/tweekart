"use client";
import type { ProductVariant } from "@/lib/types";
import { rupees } from "@/lib/format";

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
  onSelect,
  basePrice
}: {
  variants: ProductVariant[];
  selected: ProductVariant;
  onSelect: (variant: ProductVariant) => void;
  /** The listing's own price — what a variant costs when it sets none of its own. */
  basePrice: number;
}) {
  const schema = attributeSchema(variants);
  if (schema.length === 0) return null;

  return (
    <div className="space-y-3.5 mb-4">
      {schema.map(({ name, values }) => {
        // What each chip would cost if tapped. Resolved through the same
        // function the click uses, so with two attributes (Colour × Size) the
        // size prices are the prices for the colour currently chosen — not a
        // number from some other combination the buyer can't see.
        const priceOf = new Map(
          values.map(value => [
            value,
            resolveVariant(variants, selected.attributes, name, value).price ?? basePrice
          ])
        );
        // Shown only where the options genuinely cost different amounts. A
        // seller who prices every size the same would otherwise get the figure
        // from the top of the page repeated under each chip, which reads as
        // clutter rather than as information.
        const pricesVary = new Set(priceOf.values()).size > 1;
        return (
          <div key={name}>
            <div className="text-xs font-bold text-ink-500 uppercase tracking-wider mb-1.5">
              {name}: <span className="text-ink-900 normal-case font-semibold">{selected.attributes[name]}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {values.map(value => {
                const isSelected = selected.attributes[name] === value;
                const available = variants.some(v => v.attributes[name] === value && v.stock > 0);
                const price = priceOf.get(value)!;
                return (
                  // The price sits BELOW the chip rather than inside it: the
                  // chips stay one uniform size whether or not prices differ,
                  // and the value is what the buyer is scanning for.
                  <div key={value} className="flex flex-col items-center gap-1">
                    <button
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
                      // Screen readers get the price as part of the chip's
                      // name; the visible copy below is decorative.
                      aria-label={pricesVary ? `${value}, ${rupees(price)}` : undefined}
                    >
                      {value}
                      {!available && (
                        <span className="absolute inset-x-1 top-1/2 h-px bg-ink-300 -rotate-6" aria-hidden />
                      )}
                    </button>
                    {pricesVary && (
                      <span
                        aria-hidden
                        className={`text-[11px] font-bold tabular-nums ${available ? "text-success-600" : "text-ink-400"}`}
                      >
                        {rupees(price)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
