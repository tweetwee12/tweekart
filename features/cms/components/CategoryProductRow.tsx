import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ProductCard } from "@/features/products/components/ProductCard";
import { listProducts } from "@/features/products/queries";
import { ProductScroller } from "./ProductScroller";
import type { CategoryProductsPayload } from "../types";

const MAX = 12;

// Amazon/Flipkart-style rail of products, admin-configured from the CMS —
// scoped to one category, or (no category_slug) a store-wide rail, e.g. a
// "New Arrivals" row with sort: "newest". Renders nothing when the resulting
// query has no live (approved + visible + in-stock + B2C) products, so
// empty/unpriced configurations never show an empty row.
export async function CategoryProductRow({ p }: { p: CategoryProductsPayload }) {
  const { items } = await listProducts({
    category: p.category_slug || undefined,
    sort: p.sort === "newest" ? "new" : "relevance",
    page: 1
  });
  if (items.length === 0) return null;
  const products = items.slice(0, MAX);
  const viewAll = p.view_all_href ?? (p.category_slug ? `/category/${p.category_slug}` : "/products?sort=new");

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="flex items-baseline justify-between mb-4 gap-4">
        <div>
          {p.eyebrow && (
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">
              {p.eyebrow}
            </div>
          )}
          <h2 className="font-display font-extrabold text-2xl tracking-tight mt-1">{p.title}</h2>
        </div>
        <Link
          href={viewAll}
          className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700 shrink-0"
        >
          View all
          <ChevronRight size={14} strokeWidth={1.75} />
        </Link>
      </div>

      <ProductScroller>
        {products.map(pr => (
          <div key={pr.id} className="snap-start shrink-0 w-[158px] sm:w-[180px] md:w-[200px]">
            <ProductCard p={pr} />
          </div>
        ))}
      </ProductScroller>
    </section>
  );
}
