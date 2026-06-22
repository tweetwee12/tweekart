import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ProductCard } from "@/features/products/components/ProductCard";
import { listProductsByTag } from "@/features/products/queries";
import { ProductScroller } from "./ProductScroller";
import type { ProductRowPayload } from "../types";

export async function ProductRow({ p }: { p: ProductRowPayload }) {
  const products = await listProductsByTag(p.tag, 12);
  if (products.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="flex items-baseline justify-between mb-4">
        <div>
          {p.eyebrow && (
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">
              {p.eyebrow}
            </div>
          )}
          <h2 className="font-display font-extrabold text-2xl tracking-tight mt-1">{p.title}</h2>
        </div>
        {p.view_all_href && (
          <Link
            href={p.view_all_href}
            className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
          >
            View all
            <ChevronRight size={14} strokeWidth={1.75} />
          </Link>
        )}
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
