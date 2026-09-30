import "server-only";
import { getHomePage } from "@/features/cms/queries";
import { ALL_PRODUCTS_PAGE_SIZE } from "@/features/cms/home-mode";
import { getFilterFacets, getProductBySlug, listProducts, listProductsByTag, PAGE_SIZE } from "@/features/products/queries";
import { rupees } from "@/lib/format";
import { SITE_URL } from "@/lib/seo";
import { formatWarranty } from "@/lib/warranty";
import { SEARCH_HINT_PREFIX, SEARCH_HINT_WORDS, SEARCH_PLACEHOLDER } from "@/lib/search-hints";
import type { CmsSection } from "@/features/cms/types";
import type { Condition, ListingFilters, Product } from "@/lib/types";
import { SDUI_SCHEMA, type ProductCard, type SduiAction, type SduiNode, type SduiScreen } from "./schema";

// Screen builders for the Flutter app — see schema.ts for the contract. Each
// builder mirrors the website page at the same path (mobile layout), reusing
// the same queries, so the app and the site cannot drift apart on data.

// ─── Routing ────────────────────────────────────────────────────────────────

type Builder = (url: URL, match: RegExpMatchArray) => Promise<SduiScreen | null>;

const ROUTES: Array<[RegExp, Builder]> = [
  [/^\/$/, () => homeScreen()],
  [/^\/search$/, url => Promise.resolve(searchScreen(url))],
  [/^\/products$/, url => listingScreen(url, null)],
  [/^\/category\/([^/]+)$/, (url, m) => listingScreen(url, decodeURIComponent(m[1]!))],
  [/^\/products\/([^/]+)$/, (url, m) => productScreen(url, decodeURIComponent(m[1]!))]
];

function parseRoute(route: string): URL | null {
  try {
    const url = new URL(route, SITE_URL);
    return url.origin === new URL(SITE_URL).origin ? url : null;
  } catch {
    return null;
  }
}

function hasAppScreen(path: string): boolean {
  return ROUTES.some(([re]) => re.test(path));
}

/**
 * The action for a link as the website would follow it: an in-app screen when
 * the app has one for that path, otherwise the page on the website. Used for
 * every admin-authored CMS href.
 */
export function linkAction(href: string | undefined | null): SduiAction | undefined {
  if (!href) return undefined;
  const url = parseRoute(href);
  if (!url) return { type: "open_url", url: href };
  const route = url.pathname + url.search;
  return hasAppScreen(url.pathname) ? { type: "navigate", route } : { type: "open_url", url: SITE_URL + route };
}

/** Build the screen for a website path; `null` = no such page (404). */
export async function buildScreen(route: string): Promise<SduiScreen | null> {
  const url = parseRoute(route);
  if (!url) return null;
  for (const [re, build] of ROUTES) {
    const m = url.pathname.match(re);
    if (m) return build(url, m);
  }
  return unsupportedScreen(url);
}

// ─── Shared pieces ──────────────────────────────────────────────────────────

export function productCard(p: Product): ProductCard {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    image: p.images[0] ?? null,
    price: p.price,
    mrp: p.mrp,
    discount_pct: p.discount_pct,
    rating_avg: p.rating_avg,
    rating_count: p.rating_count,
    ...(p.condition === "refurbished" ? { badge: "REFURBISHED" } : {}),
    // The website card's two small lines (features/products/components/ProductCard.tsx).
    ...(p.stock > 0 && p.stock <= 3 ? { low_stock: p.stock } : {}),
    ...(p.cod_available && p.delivery_eta_days != null
      ? { delivery_note: `COD available · Delivery in ${p.delivery_eta_days} day${p.delivery_eta_days === 1 ? "" : "s"}` }
      : {}),
    action: { type: "navigate", route: `/products/${encodeURIComponent(p.slug)}` }
  };
}

/** CMS tiles still carry legacy "/products?category=x" hrefs; the site rewrites them to /category/x. */
function cleanCategoryHref(href: string): string {
  const m = href.match(/^\/products\?category=([^&]+)$/);
  return m ? `/category/${m[1]}` : href;
}

function searchBar(): SduiNode {
  return { type: "search_bar", placeholder: "Search for products, brands and more", action: { type: "navigate", route: "/search" } };
}

function screen(route: string, s: Omit<SduiScreen, "schema" | "route">): SduiScreen {
  return { schema: SDUI_SCHEMA, route, ...s };
}

// ─── Home ───────────────────────────────────────────────────────────────────

async function sectionNodes(s: CmsSection): Promise<SduiNode[]> {
  // ProductRow / CategoryProductRow / FlashSaleRow: mt-12, 24px title.
  const header = (title: string, eyebrow?: string, href?: string): SduiNode => ({
    type: "section_header",
    title,
    size: 24,
    margin_top: 48,
    ...(eyebrow ? { eyebrow } : {}),
    ...(href ? { action_label: "View all", action: linkAction(href) } : {})
  });

  switch (s.kind) {
    // Spacing and behaviour follow the website's mobile layout
    // (features/cms/components/*): hero mt-6, tiles and promo slider mt-8.
    case "hero": {
      // Phones show only slides with a dedicated 2:1 mobile image — HeroCarousel
      // skips the rest rather than squeezing in the wide desktop banner.
      const slides = (s.payload.slides ?? [])
        .filter(sl => (sl.mobile_image_url ?? "").trim())
        .map(sl => ({ url: sl.mobile_image_url!, aspect: 2, ...(sl.alt ? { alt: sl.alt } : {}), action: linkAction(sl.href) }));
      return slides.length ? [{ type: "carousel", slides, auto_play_ms: 5000, show_arrows: true, margin_top: 24 }] : [];
    }
    case "dual_banner": {
      // The promo-banner slider: a 2:1 carousel, arrows hidden on phones.
      const banners = s.payload.banners.filter(b => (b.image_url ?? "").trim());
      return banners.length
        ? [{
            type: "carousel",
            slides: banners.map(b => ({ url: b.image_url, aspect: 2, ...(b.alt ? { alt: b.alt } : {}), action: linkAction(b.href) })),
            auto_play_ms: 5000,
            show_arrows: false,
            margin_top: 32
          }]
        : [];
    }
    case "category_strip":
      return s.payload.cards.length
        ? [{
            type: "category_strip",
            margin_top: 32,
            items: s.payload.cards.map(c => ({
              label: c.name,
              ...(c.image_url ? { image: c.image_url } : {}),
              action: linkAction(cleanCategoryHref(c.href)) ?? { type: "navigate", route: `/category/${c.slug}` }
            }))
          }]
        : [];
    case "product_row": {
      const items = await listProductsByTag(s.payload.tag, 12);
      return items.length ? [header(s.payload.title, s.payload.eyebrow, s.payload.view_all_href), { type: "product_rail", items: items.map(productCard) }] : [];
    }
    case "category_products": {
      const { items } = await listProducts({
        category: s.payload.category_slug || undefined,
        sort: s.payload.sort === "newest" ? "new" : "relevance",
        page: 1,
        pageSize: 12
      });
      return items.length ? [header(s.payload.title, s.payload.eyebrow, s.payload.view_all_href), { type: "product_rail", items: items.map(productCard) }] : [];
    }
    case "flash_sale": {
      const items = await listProductsByTag("flash-sale", 12);
      if (!items.length) return [];
      const nodes: SduiNode[] = [header(s.payload.title, s.payload.eyebrow, s.payload.view_all_href)];
      if (s.payload.end_date) {
        nodes.push({ type: "countdown", ends_at: s.payload.end_date, label: s.payload.countdown_label ?? "Ends in", done_label: s.payload.countdown_done_label ?? "Sale ended" });
      }
      nodes.push({ type: "product_rail", items: items.map(productCard) });
      return nodes;
    }
    case "service_highlights":
      return s.payload.items.length
        ? [{ type: "info_list", items: s.payload.items.map(i => ({ icon: "check" as const, text: `${i.title} — ${i.subtitle}` })) }]
        : [];
    // Brand logos and testimonials are desktop marketing; the mobile site
    // shows them below the fold and the app leaves them out for now.
    default:
      return [];
  }
}

async function homeScreen(): Promise<SduiScreen> {
  const { mode, sections } = await getHomePage();
  // The search box lives in the home header (app_bar.search), as on the site.
  const body: SduiNode[] = [];
  for (const nodes of await Promise.all(sections.map(sectionNodes))) body.push(...nodes);

  if (mode.enabled) {
    const sort = mode.sort === "newest" ? "new" : "relevance";
    const { items, total } = await listProducts({ sort, page: 1, pageSize: ALL_PRODUCTS_PAGE_SIZE });
    if (items.length) {
      body.push(
        { type: "section_header", title: mode.title ?? "All products", size: 20, margin_top: 40 },
        {
          type: "product_grid",
          items: items.map(productCard),
          total,
          next: nextPage({ sort }, 1, ALL_PRODUCTS_PAGE_SIZE, total),
          // App builds that know it swap in this shopper's order from
          // POST /api/v1/feed/home (092); older builds ignore it.
          feed: "home"
        }
      );
    }
  }
  return screen("/", {
    app_bar: {
      kind: "home",
      search: {
        placeholder: SEARCH_PLACEHOLDER,
        hint_prefix: SEARCH_HINT_PREFIX,
        hint_words: [...SEARCH_HINT_WORDS],
        action: { type: "navigate", route: "/search" }
      }
    },
    body,
    max_age_s: 60
  });
}

// ─── Search ─────────────────────────────────────────────────────────────────

function searchScreen(url: URL): SduiScreen {
  return screen("/search", {
    title: "Search",
    app_bar: { kind: "title", title: "Search" },
    body: [{ type: "search_input", placeholder: "Search for products, brands and more", submit_route: "/products?q={q}", initial: url.searchParams.get("q") ?? "", autofocus: true }]
  });
}

// ─── Listing (/products and /category/:slug) ────────────────────────────────

const SORTS: Array<[NonNullable<ListingFilters["sort"]>, string]> = [
  ["relevance", "Relevance"],
  ["new", "Newest"],
  ["price-asc", "Price: low to high"],
  ["price-desc", "Price: high to low"],
  ["discount", "Discount"]
];

/** Same query-string contract as the website's listing pages. */
export function filtersFromParams(sp: URLSearchParams, category: string | null): ListingFilters {
  const condition = sp.getAll("condition").filter((c): c is Condition => c === "new" || c === "refurbished");
  const sort = SORTS.some(([k]) => k === sp.get("sort")) ? (sp.get("sort") as ListingFilters["sort"]) : "relevance";
  const num = (k: string) => (sp.get(k) && Number.isFinite(Number(sp.get(k))) ? Number(sp.get(k)) : undefined);
  return {
    q: sp.get("q")?.trim() || undefined,
    brand: sp.getAll("brand").length ? sp.getAll("brand") : undefined,
    processor: sp.getAll("processor").length ? sp.getAll("processor") : undefined,
    condition: condition.length ? condition : undefined,
    priceMin: num("priceMin"),
    priceMax: num("priceMax"),
    category: category ?? (sp.get("category") || undefined),
    sort,
    page: Math.max(1, num("page") ?? 1)
  };
}

function filtersToParams(f: ListingFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", f.q);
  if (f.category) sp.set("category", f.category);
  for (const b of f.brand ?? []) sp.append("brand", b);
  for (const p of f.processor ?? []) sp.append("processor", p);
  for (const c of f.condition ?? []) sp.append("condition", c);
  if (f.priceMin != null) sp.set("priceMin", String(f.priceMin));
  if (f.priceMax != null) sp.set("priceMax", String(f.priceMax));
  if (f.sort && f.sort !== "relevance") sp.set("sort", f.sort);
  return sp;
}

/** The infinite-scroll URL for the page after `page`, or null at the end. */
function nextPage(f: ListingFilters, page: number, pageSize: number, total: number): string | null {
  if (page * pageSize >= total) return null;
  const sp = filtersToParams(f);
  sp.set("page", String(page + 1));
  sp.set("pageSize", String(pageSize));
  return `/api/sdui/products?${sp}`;
}

/** One infinite-scroll page, for /api/sdui/products. */
export async function productPage(sp: URLSearchParams): Promise<{ items: ProductCard[]; next: string | null }> {
  const f = filtersFromParams(sp, null);
  const pageSize = Math.min(Math.max(Number(sp.get("pageSize")) || PAGE_SIZE, 1), ALL_PRODUCTS_PAGE_SIZE);
  const { items, total } = await listProducts({ ...f, pageSize });
  return { items: items.map(productCard), next: nextPage(f, f.page ?? 1, pageSize, total) };
}

async function listingScreen(url: URL, categorySlug: string | null): Promise<SduiScreen | null> {
  const f = { ...filtersFromParams(url.searchParams, categorySlug), page: 1 };
  const [{ items, total }, facets] = await Promise.all([listProducts(f), getFilterFacets()]);
  const category = f.category ? facets.categories.find(c => c.slug === f.category) : null;
  if (categorySlug && !category) return null;

  const title = f.q ? `Results for "${f.q}"` : category?.name ?? "All products";
  const base = categorySlug ? `/category/${encodeURIComponent(categorySlug)}` : "/products";
  const sortRoute = (sort: string) => {
    const sp = filtersToParams({ ...f, sort: sort as ListingFilters["sort"] });
    if (categorySlug) sp.delete("category");
    const qs = sp.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const canonical = sortRoute(f.sort ?? "relevance");

  const body: SduiNode[] = [
    searchBar(),
    { type: "chips", items: SORTS.map(([k, label]) => ({ label, selected: (f.sort ?? "relevance") === k, action: { type: "replace", route: sortRoute(k) } as SduiAction })) },
    { type: "text", text: `${total.toLocaleString("en-IN")} ${total === 1 ? "product" : "products"}`, style: "caption", tone: "muted" }
  ];
  body.push(
    items.length
      ? { type: "product_grid", items: items.map(productCard), total, next: nextPage(f, 1, PAGE_SIZE, total) }
      : {
          type: "empty_state",
          icon: "search",
          title: "No products found",
          body: f.q ? "Try a different word, or check the spelling." : "Nothing is listed here right now.",
          action_label: "Browse all products",
          action: { type: "navigate", route: "/products" }
        }
  );
  return screen(canonical, { title, app_bar: { kind: "title", title }, body, max_age_s: 60 });
}

// ─── Product ────────────────────────────────────────────────────────────────

async function productScreen(url: URL, slug: string): Promise<SduiScreen | null> {
  const p = await getProductBySlug(slug);
  if (!p) return null;
  const route = `/products/${encodeURIComponent(p.slug)}`;

  // Same selection rule the web purchase panel follows: variants carry their
  // own price, stock and images, and nothing is buyable until one is chosen.
  const variants = p.variants ?? [];
  const selected = variants.find(v => v.id === url.searchParams.get("variant")) ?? null;
  const price = selected?.price ?? p.price;
  const mrp = selected?.mrp ?? p.mrp;
  const stock = selected ? selected.stock : variants.length ? 0 : p.stock;
  const images = selected?.images.length ? selected.images : p.images;
  const discount = mrp > price ? Math.floor(((mrp - price) / mrp) * 100) : null;

  const body: SduiNode[] = [];
  if (images.length) body.push({ type: "image_gallery", images: images.map(u => ({ url: u, aspect: 1, alt: p.name })) });

  if (p.siblings?.length) {
    body.push({
      type: "variant_strip",
      label: "Available in",
      items: p.siblings.map(s => ({
        label: s.label,
        image: s.image,
        price: s.price,
        selected: s.slug === p.slug,
        in_stock: s.in_stock,
        ...(s.slug === p.slug ? {} : { action: { type: "replace", route: `/products/${encodeURIComponent(s.slug)}` } as SduiAction })
      }))
    });
  }

  body.push({ type: "text", text: p.brand, style: "label", tone: "muted" });
  body.push({ type: "text", text: p.variant_label ? `${p.name} (${p.variant_label})` : p.name, style: "title" });
  if (p.rating_count > 0) body.push({ type: "rating", avg: p.rating_avg, count: p.rating_count });
  body.push({ type: "price_block", price, mrp, discount_pct: discount, note: "Inclusive of all taxes" });

  if (variants.length) {
    body.push({
      type: "chips",
      label: "Choose an option",
      items: variants.map(v => ({
        label: Object.values(v.attributes).join(" / ") || v.sku || "Option",
        selected: v.id === selected?.id,
        disabled: v.stock <= 0,
        action: { type: "replace", route: `${route}?variant=${encodeURIComponent(v.id)}` } as SduiAction
      }))
    });
  }

  if (stock > 0 && stock <= 5) body.push({ type: "text", text: `Only ${stock} left`, style: "caption", tone: "danger" });

  const warranty = formatWarranty(p.warranty_months);
  body.push({
    type: "card",
    children: [{
      type: "info_list",
      items: [
        { icon: "truck", text: p.free_delivery ? "Free delivery" : "Courier charges added at checkout" },
        ...(p.delivery_eta_days != null ? [{ icon: "clock" as const, text: `Arrives in ${p.delivery_eta_days} day${p.delivery_eta_days === 1 ? "" : "s"}` }] : []),
        { icon: "cash", text: p.cod_available ? "Cash on delivery available" : "Prepaid only" },
        ...(warranty ? [{ icon: "shield" as const, text: warranty }] : []),
        ...(p.condition === "refurbished" ? [{ icon: "check" as const, text: "Refurbished — condition as described by the seller" }] : [])
      ]
    }]
  });

  if (p.description?.trim()) body.push({ type: "expandable_text", title: "Product description", text: p.description.trim(), collapsed_lines: 5 });
  const specs = Object.entries(p.specs ?? {}).filter(([k, v]) => k.trim() && String(v ?? "").trim());
  if (specs.length) body.push({ type: "key_value", title: "Product details", rows: specs.map(([key, value]) => ({ key, value: String(value) })) });

  const needsChoice = variants.length > 0 && !selected;
  const soldOut = !needsChoice && stock <= 0;
  const cartTarget = { product_id: p.id, ...(selected ? { variant_id: selected.id } : {}) };
  const webUrl = SITE_URL + route;

  return screen(selected ? `${route}?variant=${encodeURIComponent(selected.id)}` : route, {
    title: p.name,
    app_bar: { kind: "title", title: p.brand || "Product", share: { text: `${p.name} — ${rupees(price)} on Tweekart`, url: webUrl } },
    body,
    bottom_bar: {
      buttons: soldOut
        ? [{ label: "Out of stock", style: "secondary", action: { type: "back" }, disabled: true }]
        : [
            { label: needsChoice ? "Choose an option" : "Add to cart", style: "secondary", action: { type: "add_to_cart", ...cartTarget }, disabled: needsChoice },
            { label: "Buy now", style: "primary", action: { type: "buy_now", ...cartTarget }, disabled: needsChoice }
          ]
    },
    max_age_s: 30
  });
}

// ─── Fallback ───────────────────────────────────────────────────────────────

function unsupportedScreen(url: URL): SduiScreen {
  const webUrl = SITE_URL + url.pathname + url.search;
  return screen(url.pathname + url.search, {
    app_bar: { kind: "title", title: "Tweekart" },
    body: [{
      type: "empty_state",
      icon: "info",
      title: "Open this page on the website",
      body: "This page is not in the app yet.",
      action_label: "Open tweekart.com",
      action: { type: "open_url", url: webUrl }
    }]
  });
}
