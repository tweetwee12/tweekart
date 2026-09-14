import Link from "next/link";
import { rupees } from "@/lib/format";
import type { VariantGroupSibling } from "@/lib/types";
import { ProductImage } from "./ProductImage";

/**
 * The "Similar Products" strip on a PDP: every listing in this product's
 * variation group (migration 051), the current one marked selected.
 *
 * Each thumbnail is a link to a genuinely different page, not an in-place
 * option swap — that is what separates this from VariantPicker, which sits
 * higher on the same page and switches options within one listing.
 * Rendering both on one product is intentional and reads correctly: the
 * picker changes what you are buying, the strip changes which listing you
 * are looking at.
 *
 * A server component — the strip is static per product and needs no
 * interactivity beyond following a link.
 */
export function SimilarProducts({ siblings }: { siblings: VariantGroupSibling[] }) {
  // getVariantGroupSiblings already returns [] for a lone member; guard again
  // so the component is safe to render unconditionally from any caller.
  if (siblings.length < 2) return null;

  return (
    <section className="mt-10">
      {/* The count includes the product being viewed, matching the reference
          design this was built from: four thumbnails under the heading
          "4 Similar Products", the first of them the current listing. It is
          the size of the family, not the number of alternatives. */}
      <h2 className="font-display font-extrabold text-xl mb-3">{siblings.length} Similar Products</h2>
      {/* Horizontal scroll on narrow screens rather than wrapping: the strip
          is a single row of choices and reads as one when it stays on one
          line. -mx-1/px-1 keeps the selected ring from clipping at the edges. */}
      <ul className="flex gap-3 overflow-x-auto -mx-1 px-1 pb-1">
        {siblings.map(s => (
          <li key={s.id} className="shrink-0">
            <VariationTile sibling={s} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function VariationTile({ sibling: s }: { sibling: VariantGroupSibling }) {
  const frame = `block w-[92px] rounded-lg border-2 overflow-hidden bg-white transition-colors ${
    s.is_current ? "border-orange-500" : "border-ink-200 hover:border-orange-400"
  }`;

  const body = (
    <>
      <div className={`w-[88px] h-[88px] bg-ink-100 ${s.in_stock ? "" : "opacity-45"}`}>
        <ProductImage
          src={s.image ?? undefined}
          alt={s.label}
          width={88}
          height={88}
          className="object-cover w-full h-full"
        />
      </div>
      <div className="px-1.5 py-1.5">
        <div className="text-[11px] font-semibold text-ink-700 truncate" title={s.label}>
          {s.label}
        </div>
        {/* Price is green per the design system, and repeated per thumbnail
            because differing prices are the reason these are separate
            listings at all. A sold-out variation shows its status instead — the
            price is not the useful fact there. */}
        {s.in_stock ? (
          <div className="text-[12px] font-bold text-success-700" style={{ fontVariantNumeric: "tabular-nums" }}>
            {rupees(s.price)}
          </div>
        ) : (
          <div className="text-[12px] font-bold text-ink-400">Sold out</div>
        )}
      </div>
    </>
  );

  // The current product is not a link — there is nowhere to go, and a link to
  // the page you are on is a dead end for keyboard and screen-reader users.
  if (s.is_current) {
    return (
      <div className={frame} aria-current="true">
        {body}
        <span className="sr-only">Currently viewing</span>
      </div>
    );
  }

  return (
    <Link
      href={`/products/${s.slug}`}
      className={frame}
      aria-label={`${s.name} — ${s.label}, ${s.in_stock ? rupees(s.price) : "sold out"}`}
    >
      {body}
    </Link>
  );
}
