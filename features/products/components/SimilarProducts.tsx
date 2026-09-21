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
 * Deliberately image-only, per the app reference this was matched to: a row
 * of pictures under a small count heading, sitting between the gallery and
 * the title. Labels and prices under each tile turned a glance into reading,
 * and the thing a buyer is actually comparing here is how the variation
 * LOOKS. The dropped text moves into the link's aria-label, which is now the
 * only place a screen reader can get it.
 *
 * A server component — the strip is static per product and needs no
 * interactivity beyond following a link.
 */
export function SimilarProducts({ siblings }: { siblings: VariantGroupSibling[] }) {
  // getVariantGroupSiblings already returns [] for a lone member; guard again
  // so the component is safe to render unconditionally from any caller.
  if (siblings.length < 2) return null;

  return (
    <section className="mt-4 md:mt-5">
      {/* The count includes the product being viewed: four thumbnails under
          "4 Similar Products", the first of them the current listing. It is
          the size of the family, not the number of alternatives. */}
      <h2 className="text-[15px] font-semibold text-ink-900 mb-2.5">{siblings.length} Similar Products</h2>
      {/* Horizontal scroll on narrow screens rather than wrapping: the strip
          is a single row of choices and reads as one when it stays on one
          line. -mx-1/px-1 keeps the selected ring from clipping at the edges. */}
      <ul className="flex gap-2.5 overflow-x-auto -mx-1 px-1 pb-1 [&::-webkit-scrollbar]:hidden">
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
  // border-2 on both states, not border-2/border: a 1px difference between
  // selected and unselected would shift every tile in the row on navigation.
  const frame = `block w-[74px] rounded-md border-2 overflow-hidden bg-white transition-colors ${
    s.is_current ? "border-orange-500" : "border-ink-200 hover:border-orange-400"
  }`;

  const body = (
    <div className={`w-full aspect-[3/4] bg-ink-100 ${s.in_stock ? "" : "opacity-45"}`}>
      <ProductImage
        src={s.image ?? undefined}
        alt={s.label}
        width={74}
        height={99}
        className="object-cover w-full h-full"
      />
    </div>
  );

  // The current product is not a link — there is nowhere to go, and a link to
  // the page you are on is a dead end for keyboard and screen-reader users.
  if (s.is_current) {
    return (
      <div className={frame} aria-current="true">
        {body}
        <span className="sr-only">{s.label} — currently viewing</span>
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
