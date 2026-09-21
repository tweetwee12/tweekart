import { listProducts } from "@/features/products/queries";
import { ALL_PRODUCTS_PAGE_SIZE } from "../home-mode";
import { AllProductsFeed } from "./AllProductsFeed";
import type { HomeModePayload } from "../types";

// Server half of the homepage all-products feed: loads the first 50 products
// with the page (cookieless, so the homepage stays ISR) and hands them to the
// client grid, which fetches the rest as the shopper scrolls.
// Renders nothing when the catalogue has no live products, so switching the
// mode on with an empty store doesn't leave a bare heading behind.
export async function AllProductsSection({ mode }: { mode: HomeModePayload }) {
  const sort = mode.sort === "newest" ? "new" : "relevance";
  const { items, total } = await listProducts({ sort, page: 1, pageSize: ALL_PRODUCTS_PAGE_SIZE });
  if (items.length === 0) return null;

  return (
    <AllProductsFeed
      title={mode.title ?? "All products"}
      sort={sort}
      initial={items}
      total={total}
    />
  );
}
