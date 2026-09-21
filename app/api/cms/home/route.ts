import { NextResponse } from "next/server";
import { getHomePage } from "@/features/cms/queries";
import { listProducts, listProductsByTag } from "@/features/products/queries";
import { ALL_PRODUCTS_PAGE_SIZE } from "@/features/cms/home-mode";
import type { Product } from "@/lib/types";

// GET /api/cms/home — public, cached JSON view of the same admin-controlled
// home page CmsRenderer renders on web, with each product-bearing section's
// products pre-resolved and embedded. This lets any client (the Android app,
// etc.) render the identical CMS-ordered page without its own DB access or
// the tag/category -> product resolution logic that otherwise only lives in
// features/cms/components/*.tsx (server components the app can't call).
// When the admin CMS switch "Show all products on the home page" is on, the
// section list is already reduced to the kept kinds (banners + category tiles)
// and `all_products` describes the flat feed that belongs below them: its
// heading, its order, and its first page of products. A client that ignores
// `all_products` still renders a correct, if feedless, page. Further pages come from
// /api/products?page=N&pageSize=50&sort=…, exactly as the web grid loads them.
export async function GET() {
  const { mode, sections } = await getHomePage();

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

  let allProducts: {
    title: string;
    sort: "relevance" | "new";
    page_size: number;
    total: number;
    products: Product[];
  } | null = null;
  if (mode.enabled) {
    const sort = mode.sort === "newest" ? ("new" as const) : ("relevance" as const);
    const { items, total } = await listProducts({ sort, page: 1, pageSize: ALL_PRODUCTS_PAGE_SIZE });
    if (items.length > 0) {
      allProducts = {
        title: mode.title ?? "All products",
        sort,
        page_size: ALL_PRODUCTS_PAGE_SIZE,
        total,
        products: items
      };
    }
  }

  return NextResponse.json(
    {
      sections: resolved.filter((s): s is NonNullable<typeof s> => s !== null),
      all_products: allProducts
    },
    { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } }
  );
}
