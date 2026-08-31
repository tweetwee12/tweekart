import { NextResponse } from "next/server";
import { getHomeSections } from "@/features/cms/queries";
import { listProducts, listProductsByTag } from "@/features/products/queries";
import type { Product } from "@/lib/types";

// GET /api/cms/home — public, cached JSON view of the same admin-controlled
// home page CmsRenderer renders on web, with each product-bearing section's
// products pre-resolved and embedded. This lets any client (the Android app,
// etc.) render the identical CMS-ordered page without its own DB access or
// the tag/category -> product resolution logic that otherwise only lives in
// features/cms/components/*.tsx (server components the app can't call).
export async function GET() {
  const sections = await getHomeSections();

  const resolved = await Promise.all(
    sections.map(async (s) => {
      let products: Product[] = [];

      if (s.kind === "product_row") {
        products = await listProductsByTag(s.payload.tag, 12);
        if (products.length === 0) return null;
      } else if (s.kind === "category_products") {
        const { items } = await listProducts({ category: s.payload.category_slug, sort: "relevance", page: 1 });
        if (items.length === 0) return null;
        products = items.slice(0, 12);
      } else if (s.kind === "flash_sale") {
        products = await listProductsByTag("flash-sale", 12);
        if (products.length === 0) return null;
      }

      return { id: s.id, kind: s.kind, ...s.payload, products };
    })
  );

  return NextResponse.json(
    { sections: resolved.filter((s): s is NonNullable<typeof s> => s !== null) },
    { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } }
  );
}
