import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { JsonLd } from "@/components/JsonLd";
import { SITE_URL, absoluteUrl } from "@/lib/seo";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";
import { getProductBySlug } from "@/features/products/queries";
import { B2BPriceStrip } from "@/features/products/components/B2BPriceStrip";
import { ProductPurchasePanel } from "@/features/products/components/ProductPurchasePanel";
import { DEFAULT_RETURN_POLICY, DEFAULT_RETURN_WINDOW_DAYS, returnBadge, returnSummary } from "@/lib/return-policy";
import { ReviewsList } from "@/features/products/components/ReviewsList";
import { SimilarProducts } from "@/features/products/components/SimilarProducts";
import { RelatedProductsFeed } from "@/features/products/components/RelatedProductsFeed";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { WriteReviewSection } from "@/features/products/components/WriteReviewSection";

// Dynamic: the page renders TopNav -> useCart, which needs the per-request
// auth state. (Was ISR `revalidate = 300` before the cart wrapper was added.)
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return {};
  // Every listing in a variation group (migration 051) is created as a copy, so
  // they share a name, a brand and a description. Without the variation label
  // the title, a family of five ships five pages that are identical to a
  // crawler — Google collapses them and picks one — and indistinguishable to
  // anyone with several tabs open. The label is the only thing that differs.
  const displayName = variantName(p);
  const title = `${displayName} — ${p.brand}`;
  const description =
    p.description?.trim() ||
    `Buy ${displayName} by ${p.brand} (${p.condition}) at Tweekart — tracked delivery, easy returns${p.cod_available ? " and cash on delivery" : ""}.`;
  const canonical = `/products/${slug}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      title: `${title} · Tweekart`,
      description,
      url: absoluteUrl(canonical),
      images: p.images?.length ? [p.images[0]] : undefined
    },
    twitter: { card: "summary_large_image", title, description, images: p.images?.length ? [p.images[0]] : undefined }
  };
}

type LoadedProduct = NonNullable<Awaited<ReturnType<typeof getProductBySlug>>>;

/**
 * The product's name with its variation label appended, when it has one.
 *
 * Uses `variant_label` rather than the sibling strip's `label`, which falls
 * back to the product name — that fallback would render "Bow Clip — Bow Clip"
 * for a listing whose label was never set.
 */
function variantName(p: LoadedProduct): string {
  const label = p.variant_label?.trim();
  return label ? `${p.name} — ${label}` : p.name;
}

function productJsonLd(p: LoadedProduct) {
  const condition =
    p.condition === "refurbished" ? "https://schema.org/RefurbishedCondition" : "https://schema.org/NewCondition";
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: variantName(p),
    image: p.images ?? [],
    description:
      p.description?.trim() ||
      `${variantName(p)} by ${p.brand} — ${p.condition} ${p.category} at Tweekart.`,
    brand: { "@type": "Brand", name: p.brand },
    category: p.category,
    itemCondition: condition,
    offers: {
      "@type": "Offer",
      url: absoluteUrl(`/products/${p.slug}`),
      priceCurrency: "INR",
      price: p.price,
      itemCondition: condition,
      availability: p.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: { "@type": "Organization", name: p.seller?.name ?? "Tweekart" }
    }
  };
  // Warranty (migration 058) — only when there is cover to declare. A null
  // (never asked) and a 0 ("No warranty") are both nothing to promise, and a
  // WarrantyPromise of zero months would be a claim of its own.
  if (typeof p.warranty_months === "number" && p.warranty_months > 0) {
    (data.offers as Record<string, unknown>).warranty = {
      "@type": "WarrantyPromise",
      durationOfWarranty: { "@type": "QuantitativeValue", value: p.warranty_months, unitCode: "MON" }
    };
  }
  // Only emit a rating when there's at least one — Google errors on 0/0.
  if (p.rating_count > 0) {
    data.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: p.rating_avg,
      reviewCount: p.review_count,
      ratingCount: p.rating_count
    };
  }
  return data;
}

export default async function PdpPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ variant?: string | string[] }>;
}) {
  const { slug } = await params;
  const { variant } = await searchParams;
  const p = await getProductBySlug(slug);
  if (!p) notFound();

  const hasVariants = !!p.variants?.length;
  const isAuth = !!(await getAuthUserId());

  // Only the rows the seller actually filled in. Older listings can carry a
  // key with a blank value (the seller form drops those on save now), and a
  // half-empty table reads as a bug rather than as missing detail.
  const specs = Object.entries(p.specs ?? {}).filter(([k, v]) => k.trim() && String(v ?? "").trim());

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      ...(p.category_slug
        ? [{ "@type": "ListItem", position: 2, name: p.category, item: absoluteUrl(`/category/${p.category_slug}`) }]
        : []),
      {
        "@type": "ListItem",
        position: p.category_slug ? 3 : 2,
        name: variantName(p),
        item: absoluteUrl(`/products/${p.slug}`)
      }
    ]
  };

  return (
    <CartProvider isAuth={isAuth}>
      <JsonLd data={[productJsonLd(p), breadcrumbLd]} />
      <TopNav />
      <main className="bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-6">
          <nav className="hidden md:flex text-xs text-ink-500 items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-orange-600">Home</Link>
            <ChevronRight size={12} strokeWidth={1.75} />
            {p.category_slug ? (
              <Link href={`/category/${p.category_slug}`} className="hover:text-orange-600">{p.category}</Link>
            ) : (
              <span>{p.category}</span>
            )}
            <ChevronRight size={12} strokeWidth={1.75} />
            <span className="text-ink-900 font-semibold">{p.brand}</span>
          </nav>

          {/* Variation siblings (migration 051) — separate listings, so these
              are links to other pages. Handed to the panel rather than placed
              after it so it renders under the gallery and above the title:
              which variation you are looking at is the first decision, not
              supporting detail like the product details table. */}
          <ProductPurchasePanel
            product={p}
            b2bStrip={hasVariants ? null : <B2BPriceStrip productId={p.id} productSlug={p.slug} />}
            variationStrip={p.siblings?.length ? <SimilarProducts siblings={p.siblings} /> : null}
            initialVariantId={typeof variant === "string" ? variant : null}
          />

          {/* Description — the seller-authored copy. Rendered with
              whitespace-pre-line so the line breaks they typed in the seller
              form survive; the field is plain text, never HTML. */}
          {p.description?.trim() && (
            <section className="mt-10">
              <h2 className="font-display font-extrabold text-xl mb-3">Product description</h2>
              <div className="bg-white border border-ink-200 rounded-lg p-6">
                <p className="text-sm leading-relaxed text-ink-600 whitespace-pre-line">
                  {p.description.trim()}
                </p>
              </div>
            </section>
          )}

          {/* Product details — dropped entirely when the seller added none, the
              same way the description above is. An empty-state card is noise
              on a page a buyer is scanning for real detail. */}
          {specs.length > 0 && (
            <section className="mt-10">
              <h2 className="font-display font-extrabold text-xl mb-3">Product details</h2>
              <div className="bg-white border border-ink-200 rounded-lg p-6">
                <table className="w-full text-sm">
                  <tbody>
                    {specs.map(([k, v]) => (
                      <tr key={k} className="border-b border-ink-100 last:border-b-0">
                        <td className="py-2.5 text-ink-500 w-44 text-[13px]">{k}</td>
                        <td className="py-2.5 text-ink-900 font-semibold">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Reviews */}
          <section id="reviews" className="mt-10 space-y-4 scroll-mt-24">
            <h2 className="font-display font-extrabold text-xl">Reviews</h2>
            <WriteReviewSection productId={p.id} productSlug={p.slug} />
            <ReviewsList productId={p.id} />
          </section>

          {/* Seller — who the buyer is actually buying from, and what "reviewed"
              means, so the badge is not a claim we cannot back. */}
          {p.seller && (
            <section className="mt-10">
              <h2 className="font-display font-extrabold text-xl mb-3">Seller</h2>
              <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600 space-y-2">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-extrabold text-base text-ink-900">{p.seller.name}</span>
                  {p.seller.code && <span className="font-mono text-[12px] text-ink-500">{p.seller.code}</span>}
                  {p.seller.gst_verified && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-success-50 text-success-700">GST VERIFIED</span>
                  )}
                </p>
                <p>
                  {[p.seller.ships_from && `Ships from ${p.seller.ships_from}`, p.seller.since && `Selling on Tweekart since ${p.seller.since}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-[13px] text-ink-500 leading-relaxed">
                  Every seller is reviewed by Tweekart before they can list: their business details, PAN and pickup
                  address are checked, and each listing is approved before it goes live.
                  {p.seller.gst_verified
                    ? " This seller has also proved their GSTIN with the GST department's one-time password."
                    : ""}{" "}
                  <Link href="/buyer-protection" className="font-semibold text-orange-600 hover:text-orange-700">
                    Buyer protection
                  </Link>{" "}
                  covers every order.
                </p>
              </div>
            </section>
          )}

          {/* Returns (migration 093) — the listing's own terms, and who pays
              the return courier, stated before the buyer pays. */}
          <section className="mt-10">
            <h2 className="font-display font-extrabold text-xl mb-3">Returns</h2>
            <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600 space-y-2">
              <p className="font-semibold text-ink-900">
                {returnBadge(p.return_policy ?? DEFAULT_RETURN_POLICY, p.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS)}
              </p>
              <p>{returnSummary(p.return_policy ?? DEFAULT_RETURN_POLICY, p.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS)}</p>
              {p.return_policy !== "non_returnable" && (
                <p>
                  The item must be unused, with its tags, accessories and original packaging. Start from your order
                  page; we arrange the pickup.
                </p>
              )}
              <p>Return pickup is free — the courier is paid by the seller, never by you.</p>
              <p>
                <Link href="/returns" className="font-semibold text-orange-600 hover:text-orange-700">
                  Full returns &amp; refunds policy
                </Link>
              </p>
            </div>
          </section>

          {/* Delivery promise */}
          <section className="mt-10">
            <h2 className="font-display font-extrabold text-xl mb-3">Delivery</h2>
            <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600">
              {p.free_delivery ? "Free delivery" : "Courier charges added at checkout"} ·{" "}
              {p.cod_available ? "COD available" : "Prepaid only"} ·{" "}
              {p.delivery_eta_days != null
                ? `Arrives in ${p.delivery_eta_days} day${p.delivery_eta_days === 1 ? "" : "s"}`
                : "Delivery ETA confirmed at checkout"}
              {/* GST law: a seller with no GSTIN, or a composition one, may sell
                  only within their own state (migration 102). Checkout refuses
                  other states; this says so before the buyer gets there. */}
              {p.seller?.delivers_only_within && (
                <p className="mt-2 font-semibold text-ink-900">
                  Delivers only within {p.seller.delivers_only_within}.
                </p>
              )}
            </div>
          </section>

          {/* Related products, then the shopper's feed as they keep scrolling.
              Last on the page because it does not end. */}
          {/* Product cards carry the wishlist heart, which needs its provider. */}
          <WishlistProvider isAuth={isAuth}>
            <RelatedProductsFeed productId={p.id} exclude={(p.siblings ?? []).map(s => s.id)} />
          </WishlistProvider>
        </div>
      </main>
      <StorefrontFooter />
      <CartDrawer />
    </CartProvider>
  );
}
