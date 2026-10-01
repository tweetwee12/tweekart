"use client";
import { useState, type ReactNode } from "react";
import { BadgeCheck, CalendarCheck, ShieldCheck, RotateCcw, Truck } from "lucide-react";
import type { Product, ProductVariant } from "@/lib/types";
import { DEFAULT_RETURN_POLICY, DEFAULT_RETURN_WINDOW_DAYS, returnBadge } from "@/lib/return-policy";
import { SizeChartButton } from "./SizeChartButton";
import { formatWarranty } from "@/lib/warranty";
import { rupees, savings } from "@/lib/format";
import { ProductGallery } from "./ProductGallery";
import { PriceBadge } from "./PriceBadge";
import { PincodeChecker } from "./PincodeChecker";
import { AddToCartActions } from "./AddToCartActions";
import { VariantPicker } from "./VariantPicker";

// Matches the floor-not-round convention in features/products/queries.ts mapRow.
function discountPct(mrp: number, price: number): number | null {
  return mrp > price ? Math.floor(((mrp - price) / mrp) * 100) : null;
}

// First in-stock variant, or just the first one if all are sold out — never
// land the picker on a combo the seller didn't actually list.
function defaultVariant(variants: ProductVariant[]): ProductVariant {
  return variants.find(v => v.stock > 0) ?? variants[0];
}

export function ProductPurchasePanel({
  product: p,
  b2bStrip,
  variationStrip,
  initialVariantId
}: {
  product: Product;
  b2bStrip: ReactNode;
  variationStrip?: ReactNode;
  /** ?variant= — e.g. the variant whose photo matched a search by photo. Ignored if unknown or sold out. */
  initialVariantId?: string | null;
}) {
  const hasVariants = !!p.variants && p.variants.length > 0;
  const [selected, setSelected] = useState<ProductVariant | null>(() => {
    if (!hasVariants) return null;
    const wanted = initialVariantId ? p.variants!.find(v => v.id === initialVariantId && v.stock > 0) : undefined;
    return wanted ?? defaultVariant(p.variants!);
  });

  const price = selected ? selected.price ?? p.price : p.price;
  const mrp = selected ? selected.mrp ?? p.mrp : p.mrp;
  const stock = selected ? selected.stock : p.stock;
  const images = selected && selected.images.length > 0 ? selected.images : p.images;
  const inStock = stock > 0;
  const youSave = savings(mrp, price);
  // Warranty (migration 058). Null for a listing that was never asked for one
  // — every category outside electronics and appliances — so the tile appears
  // only where an answer exists. "No warranty" is shown as plainly as "1 year
  // warranty": a buyer deciding on a ₹40,000 appliance needs both.
  const warranty = formatWarranty(p.warranty_months);

  return (
    <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-5 md:gap-8">
      {/* Gallery and the variation strip share one grid cell so the strip sits
          directly under the carousel and above the title on mobile — the app
          reference's order. As a bare grid child it would land in the second
          column on desktop instead, between the gallery and the details. */}
      <div>
        {/* key remounts the gallery (resetting its internal slide index)
            whenever the selected variant's own images take over. */}
        <ProductGallery key={selected?.id ?? "base"} images={images} alt={p.name} isRefurb={p.condition === "refurbished"} />
        {variationStrip}
      </div>

      <div>
        <div className="text-xs font-bold text-ink-500 uppercase tracking-wider">{p.brand}</div>
        <h1 className="font-display font-extrabold text-2xl md:text-3xl leading-tight tracking-tight mt-1.5 mb-3">
          {p.name}
        </h1>
        <div className="flex items-center gap-2 mb-3.5">
          {p.rating_count > 0 ? (
            <>
              <span className="bg-success-50 text-success-700 px-2 py-0.5 rounded-sm text-xs font-bold inline-flex items-center gap-1">
                ★ {p.rating_avg.toFixed(1)}
              </span>
              <a href="#reviews" className="text-[13px] text-ink-500 hover:text-ink-800">
                {p.rating_count.toLocaleString("en-IN")} rating{p.rating_count === 1 ? "" : "s"} ·{" "}
                {p.review_count.toLocaleString("en-IN")} review{p.review_count === 1 ? "" : "s"}
              </a>
            </>
          ) : (
            // A ★ 0.0 badge reads as "rated zero stars" — say what it means.
            <a href="#reviews" className="text-[13px] text-ink-500 hover:text-ink-800">No reviews yet</a>
          )}
        </div>

        <div className="bg-white border border-ink-200 rounded-lg p-5 mb-4">
          <PriceBadge price={price} mrp={mrp} discountPct={discountPct(mrp, price)} size="xl" />
          {youSave > 0 && (
            <div className="flex items-center gap-1.5 mt-2 text-success-700 text-[13px] font-semibold">
              <BadgeCheck size={16} strokeWidth={1.75} />
              You save {rupees(youSave)}
            </div>
          )}

          {p.seller && (
            <p className="mt-3 text-[13px] text-ink-600">
              Sold by <span className="font-semibold text-ink-900">{p.seller.name}</span>
              {p.seller.ships_from ? ` · ships from ${p.seller.ships_from}` : ""}
            </p>
          )}

          <PincodeChecker productSlug={p.slug} />

          {hasVariants && (
            <div className="mt-4">
              <VariantPicker variants={p.variants!} selected={selected!} onSelect={setSelected} basePrice={p.price} />
            </div>
          )}
          {p.size_chart && (
            <div className="mt-3">
              <SizeChartButton chart={p.size_chart} selectedSize={selected?.attributes?.Size ?? selected?.attributes?.size ?? null} />
            </div>
          )}

          {!inStock && (
            <div className="mt-4 px-3 py-2.5 bg-danger-50 text-danger-700 text-sm font-bold rounded-sm">
              Out of stock
            </div>
          )}
          {inStock && stock <= 3 && (
            <div className="mt-3 text-warning-700 text-[13px] font-semibold">Only {stock} left</div>
          )}

          <AddToCartActions
            productId={p.id}
            variantId={selected?.id ?? null}
            inStock={inStock}
            maxQty={stock}
          />
        </div>

        {!hasVariants && b2bStrip}

        {/* Four tiles wrap to two rows of two on a phone rather than leaving a
            single orphan; three still sit on one row, as they always have. */}
        <div className={`grid gap-3 ${warranty ? "grid-cols-2 md:grid-cols-4" : "grid-cols-3"}`}>
          {[
            ...(warranty ? [{ Icon: CalendarCheck, t: warranty }] : []),
            { Icon: ShieldCheck, t: "Buyer protection" },
            { Icon: RotateCcw, t: returnBadge(p.return_policy ?? DEFAULT_RETURN_POLICY, p.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS) },
            // Free only where the seller pays for it; otherwise the courier's
            // rate is added at checkout (migration 067).
            { Icon: Truck, t: p.free_delivery ? "Free delivery" : "Tracked delivery" }
          ].map(({ Icon, t }) => (
            <div key={t} className="flex gap-2 items-center px-3 py-2.5 border border-ink-200 rounded-md bg-white">
              <Icon size={18} strokeWidth={1.75} className="text-ink-600" />
              <span className="text-xs font-semibold">{t}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
