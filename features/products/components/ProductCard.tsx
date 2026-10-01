import Link from "next/link";
import type { Product } from "@/lib/types";
import { rupees } from "@/lib/format";
import { PriceBadge } from "./PriceBadge";
import { ProductImage } from "./ProductImage";
import { WishlistButton } from "@/features/wishlist/components/WishlistButton";
import { ProductClickTracker } from "@/features/analytics/ProductClickTracker";

export function ProductCard({ p, variantId }: { p: Product; variantId?: string | null }) {
  const lowStock = p.stock > 0 && p.stock <= 3 ? p.stock : null;
  const cover = p.images[0];
  // variantId: open the product on that variant (search by photo matched its image).
  const href = `/products/${p.slug}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ""}`;

  return (
    // The tracker is a thin client wrapper (display: contents) so this card
    // stays a Server Component and the storefront stays statically cached.
    <ProductClickTracker path={href}>
    <Link
      href={href}
      className="group flex flex-col bg-white border border-ink-200 rounded-lg overflow-hidden shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-[180ms] ease-tk-out"
    >
      <div className="relative aspect-square bg-white">
        <div className="absolute top-2.5 left-2.5 z-[1] flex flex-col items-start gap-1.5">
          {p.discount_pct != null && p.discount_pct > 0 && (
            <span className="bg-danger-500 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-pill">
              −{p.discount_pct}%
            </span>
          )}
          {p.condition === "refurbished" && (
            <span className="bg-orange-50 text-orange-700 text-[10px] font-bold px-2 py-0.5 rounded-pill">
              REFURBISHED
            </span>
          )}
        </div>
        <div className="absolute top-2.5 right-2.5 z-[1]">
          <WishlistButton productId={p.id} size="sm" />
        </div>
        {/* fill image is absolutely positioned, so a portrait/landscape photo
            can never stretch the tile out of its 1:1 ratio (Amazon/Flipkart
            style). p-4 gives the product breathing room inside the white tile. */}
        <ProductImage
          src={cover}
          alt={p.name}
          width={300}
          height={300}
          fill
          className="object-contain p-4 group-hover:scale-[1.03] transition-transform duration-[180ms] ease-tk-out"
        />
      </div>
      <div className="p-3.5 flex flex-col gap-1">
        <span className="text-[11px] text-ink-500 font-semibold uppercase tracking-wider">{p.brand}</span>
        <h3 className="font-display font-bold text-sm leading-snug line-clamp-2 min-h-[36px]">{p.name}</h3>
        <div className="mt-1">
          {p.variant_price_min != null && p.variant_price_max != null && p.variant_price_min < p.variant_price_max ? (
            // Sizes/colours at different prices: quote the cheapest, as "From",
            // and drop the MRP/discount, which belong to one variant only.
            <span className="inline-flex items-baseline gap-1" style={{ fontVariantNumeric: "tabular-nums" }}>
              <span className="text-[12px] text-ink-500 font-semibold">From</span>
              <span className="font-display font-extrabold text-success-600 tracking-tight text-base">
                {rupees(p.variant_price_min)}
              </span>
            </span>
          ) : (
            <PriceBadge
              price={p.variant_price_min ?? p.price}
              mrp={p.mrp}
              discountPct={
                p.variant_price_min != null && p.mrp > p.variant_price_min
                  ? Math.floor(((p.mrp - p.variant_price_min) / p.mrp) * 100)
                  : p.variant_price_min != null
                    ? null
                    : p.discount_pct
              }
              size="sm"
            />
          )}
        </div>
        {lowStock != null && (
          <span className="text-[11px] mt-0.5 text-warning-700 font-semibold">Only {lowStock} left</span>
        )}
        {p.cod_available && p.delivery_eta_days != null && (
          <span className="text-[11px] mt-0.5 text-ink-500">
            COD available · Delivery in {p.delivery_eta_days} day{p.delivery_eta_days === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </Link>
    </ProductClickTracker>
  );
}
