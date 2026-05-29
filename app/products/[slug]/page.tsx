import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, ShieldCheck, RotateCcw, Truck, BadgeCheck } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";
import { getProductBySlug } from "@/features/products/queries";
import { PriceBadge } from "@/features/products/components/PriceBadge";
import { ProductGallery } from "@/features/products/components/ProductGallery";
import { AddToCartActions } from "@/features/products/components/AddToCartActions";
import { PincodeChecker } from "@/features/products/components/PincodeChecker";
import { B2BPriceStrip } from "@/features/products/components/B2BPriceStrip";
import { ReviewsList } from "@/features/products/components/ReviewsList";
import { WriteReviewSection } from "@/features/products/components/WriteReviewSection";
import { RETURN_WINDOW_DAYS } from "@/lib/policies";
import { rupees, savings } from "@/lib/format";

// Dynamic: the page renders TopNav -> useCart, which needs the per-request
// auth state. (Was ISR `revalidate = 300` before the cart wrapper was added.)
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return {};
  return { title: `${p.name} — ${p.brand}` };
}

export default async function PdpPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) notFound();

  const inStock = p.stock > 0;
  const youSave = savings(p.mrp, p.price);
  const isAuth = !!(await getAuthUserId());

  return (
    <CartProvider isAuth={isAuth}>
      <TopNav />
      <main className="bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6">
          <nav className="text-xs text-ink-500 flex items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-orange-600">Home</Link>
            <ChevronRight size={12} strokeWidth={1.75} />
            {p.category_slug ? (
              <Link href={`/products?category=${p.category_slug}`} className="hover:text-orange-600">{p.category}</Link>
            ) : (
              <span>{p.category}</span>
            )}
            <ChevronRight size={12} strokeWidth={1.75} />
            <span className="text-ink-900 font-semibold">{p.brand}</span>
          </nav>

          <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-8">
            <ProductGallery images={p.images} alt={p.name} isRefurb={p.condition === "refurbished"} />

            <div>
              <div className="text-xs font-bold text-ink-500 uppercase tracking-wider">{p.brand}</div>
              <h1 className="font-display font-extrabold text-3xl leading-tight tracking-tight mt-1.5 mb-3">
                {p.name}
              </h1>
              <div className="flex items-center gap-2 mb-3.5">
                <span className="bg-success-50 text-success-700 px-2 py-0.5 rounded-sm text-xs font-bold inline-flex items-center gap-1">
                  ★ {p.rating_avg.toFixed(1)}
                </span>
                <span className="text-[13px] text-ink-500">
                  {p.rating_count.toLocaleString("en-IN")} ratings · {p.review_count.toLocaleString("en-IN")} reviews
                </span>
              </div>

              <div className="bg-white border border-ink-200 rounded-lg p-5 mb-4">
                <PriceBadge price={p.price} mrp={p.mrp} discountPct={p.discount_pct} size="xl" />
                {youSave > 0 && (
                  <div className="flex items-center gap-1.5 mt-2 text-success-700 text-[13px] font-semibold">
                    <BadgeCheck size={16} strokeWidth={1.75} />
                    You save {rupees(youSave)}
                  </div>
                )}

                <PincodeChecker />

                {!inStock && (
                  <div className="mt-4 px-3 py-2.5 bg-danger-50 text-danger-700 text-sm font-bold rounded-sm">
                    Out of stock
                  </div>
                )}
                {inStock && p.stock <= 3 && (
                  <div className="mt-3 text-warning-700 text-[13px] font-semibold">Only {p.stock} left</div>
                )}

                <AddToCartActions productId={p.id} inStock={inStock} maxQty={p.stock} />
              </div>

              <B2BPriceStrip productId={p.id} productSlug={p.slug} />

              <div className="grid grid-cols-3 gap-3">
                {[
                  { Icon: ShieldCheck, t: "Buyer protection" },
                  { Icon: RotateCcw, t: `${RETURN_WINDOW_DAYS}-day replace` },
                  { Icon: Truck, t: "Free delivery" }
                ].map(({ Icon, t }) => (
                  <div key={t} className="flex gap-2 items-center px-3 py-2.5 border border-ink-200 rounded-md bg-white">
                    <Icon size={18} strokeWidth={1.75} className="text-ink-600" />
                    <span className="text-xs font-semibold">{t}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Specifications */}
          <section className="mt-10">
            <h2 className="font-display font-extrabold text-xl mb-3">Specifications</h2>
            <div className="bg-white border border-ink-200 rounded-lg p-6">
              {Object.keys(p.specs ?? {}).length === 0 ? (
                <p className="text-sm text-ink-500">No specifications provided for this product.</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {Object.entries(p.specs).map(([k, v]) => (
                      <tr key={k} className="border-b border-ink-100 last:border-b-0">
                        <td className="py-2.5 text-ink-500 w-44 text-[13px]">{k}</td>
                        <td className="py-2.5 text-ink-900 font-semibold">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* Reviews */}
          <section className="mt-10 space-y-4">
            <h2 className="font-display font-extrabold text-xl">Reviews</h2>
            <WriteReviewSection productId={p.id} productSlug={p.slug} />
            <ReviewsList productId={p.id} />
          </section>

          {/* Delivery promise */}
          <section className="mt-10 mb-12">
            <h2 className="font-display font-extrabold text-xl mb-3">Delivery</h2>
            <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600">
              {p.free_delivery ? "Free delivery" : "Standard delivery charges apply"} ·{" "}
              {p.cod_available ? "COD available" : "Prepaid only"} ·{" "}
              {p.delivery_eta_days != null
                ? `Arrives in ${p.delivery_eta_days} day${p.delivery_eta_days === 1 ? "" : "s"}`
                : "Delivery ETA confirmed at checkout"}
            </div>
          </section>
        </div>
      </main>
      <Footer />
      <CartDrawer />
    </CartProvider>
  );
}
