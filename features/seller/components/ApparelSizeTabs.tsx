"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import {
  CUSTOM_GARMENT_ID,
  MAX_CUSTOM_SIZES,
  garmentTypeOf,
  type ApparelSizeGroup
} from "@/lib/apparel-sizes";

/**
 * Garment type picker for apparel listings — the step that decides WHICH size
 * scale the variant builder below offers (see `lib/apparel-sizes.ts` for why
 * the scale is picked before the sizes).
 *
 * Renders nothing on its own for non-apparel categories; the product form
 * simply doesn't mount it.
 */
export function ApparelSizeTabs({
  group,
  selectedId,
  onSelect,
  customSizes,
  onCustomSizesChange
}: {
  group: ApparelSizeGroup;
  selectedId: string | null;
  onSelect: (id: string) => void;
  customSizes: string[];
  onCustomSizesChange: (sizes: string[]) => void;
}) {
  const [pendingSize, setPendingSize] = useState("");
  const selected = garmentTypeOf(group, selectedId);
  const isCustom = selectedId === CUSTOM_GARMENT_ID;

  function addCustomSize() {
    const value = pendingSize.trim();
    if (!value || customSizes.length >= MAX_CUSTOM_SIZES) return;
    // Case-insensitive de-dupe: "Free size" and "Free Size" are one size, and
    // two rows for the same size can't both be stocked.
    if (customSizes.some(s => s.toLowerCase() === value.toLowerCase())) {
      setPendingSize("");
      return;
    }
    onCustomSizesChange([...customSizes, value]);
    setPendingSize("");
  }

  return (
    <div className="col-span-2">
      <div className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Garment type</div>
      <p className="text-[11px] text-ink-500 mt-0.5 leading-snug">
        Pick what you are selling and the right sizes appear below — a t-shirt is S/M/L, jeans are a waist, kidswear is
        an age.
      </p>

      <div className="flex flex-wrap gap-1.5 mt-2">
        {group.types.map(type => {
          const active = type.id === selectedId;
          return (
            <button
              key={type.id}
              type="button"
              onClick={() => onSelect(type.id)}
              aria-pressed={active}
              className={`h-9 px-3.5 rounded-pill text-[13px] font-semibold border transition-colors ${
                active
                  ? "border-orange-500 bg-orange-50 text-orange-700"
                  : "border-ink-200 text-ink-700 hover:border-orange-400"
              }`}
            >
              {type.label}
            </button>
          );
        })}
      </div>

      {selected?.hint && <p className="text-[11px] text-ink-500 mt-2">{selected.hint}</p>}

      {isCustom && (
        <div className="mt-3 border border-ink-200 rounded-md p-3">
          <div className="flex flex-wrap gap-1.5">
            {customSizes.map(size => (
              <span
                key={size}
                className="inline-flex items-center gap-1 h-8 pl-3 pr-1.5 rounded-pill border border-orange-500 bg-orange-50 text-orange-700 text-[13px] font-semibold"
              >
                {size}
                <button
                  type="button"
                  onClick={() => onCustomSizesChange(customSizes.filter(s => s !== size))}
                  className="w-5 h-5 flex items-center justify-center rounded-pill hover:bg-orange-100"
                  aria-label={`Remove size ${size}`}
                >
                  <X size={12} strokeWidth={2.25} />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input
              value={pendingSize}
              onChange={e => setPendingSize(e.target.value)}
              onKeyDown={e => {
                // Enter adds the size rather than submitting the whole product.
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomSize();
                }
              }}
              maxLength={24}
              placeholder="e.g. 7-8 Y, 90 cm, Free Size"
              className="flex-1 h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
            />
            <button
              type="button"
              onClick={addCustomSize}
              disabled={!pendingSize.trim() || customSizes.length >= MAX_CUSTOM_SIZES}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:border-orange-500 hover:text-orange-600 disabled:opacity-50 disabled:hover:border-ink-200 disabled:hover:text-ink-700"
            >
              <Plus size={15} strokeWidth={2} />
              Add size
            </button>
          </div>
          <p className="text-[11px] text-ink-500 mt-1.5">
            {customSizes.length === 0
              ? "Add every size you stock. Each one becomes a row below with its own stock count."
              : `${customSizes.length} of ${MAX_CUSTOM_SIZES} sizes added.`}
          </p>
        </div>
      )}
    </div>
  );
}
