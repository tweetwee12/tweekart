import { notFound } from "next/navigation";
import { ChevronRight, ShieldCheck, RotateCcw, Truck, BadgeCheck, MapPin, Building2, ArrowRight } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";
import { getProductBySlug } from "@/features/products/queries";
import { PriceBadge } from "@/features/products/components/PriceBadge";
import { ProductGallery } from "@/features/products/components/ProductGallery";
import { AddToCartActions } from "@/features/products/components/AddToCartActions";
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
        <div className="max-w-[1280px] mx-auto px-6 py-6">
          <nav className="text-xs text-ink-500 flex items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
            <a>Home</a>
            <ChevronRight size={12} strokeWidth={1.75} />
            <a>{p.category}</a>
            <ChevronRight size={12} strokeWidth={1.75} />
            <span className="text-ink-900 font-semibold">{p.brand}</span>
          </nav>

          <div className="grid md:grid-cols-[1.1fr_1fr] gap-8">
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

                <div className="flex items-center gap-2 mt-4 text-[13px] text-ink-600">
                  <MapPin size={16} strokeWidth={1.75} />
                  Deliver to <b className="text-ink-900">110001</b>
                  <a className="text-orange-600 font-bold cursor-pointer">Change</a>
                  {inStock && p.delivery_eta_days != null && (
                    <span className="ml-auto text-success-700 font-semibold">
                      Delivery in {p.delivery_eta_days} day{p.delivery_eta_days === 1 ? "" : "s"}
                    </span>
                  )}
                </div>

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

              <div className="bg-b2b-50 rounded-lg p-3.5 flex gap-3 items-center mb-4">
                <div className="w-10 h-10 bg-white rounded-md flex items-center justify-center text-b2b-500">
                  <Building2 size={20} strokeWidth={1.75} />
                </div>
                <div className="flex-1">
                  <div className="font-bold text-sm">Buying for a business?</div>
                  <div className="text-xs text-ink-600 mt-0.5">
                    Tier price starts at <b className="text-b2b-500">{rupees(Math.round(p.price * 0.86))}</b>/unit for 51+ units · MOQ 10
                  </div>
                </div>
                <a className="text-sm font-bold text-b2b-500 inline-flex items-center gap-1 px-3 h-9 border border-b2b-500 rounded-md hover:bg-white">
                  View B2B price
                  <ArrowRight size={14} strokeWidth={1.75} />
                </a>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {[
                  { Icon: ShieldCheck, t: "Buyer protection" },
                  { Icon: RotateCcw, t: "7-day replace" },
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
            </div>
          </section>

          {/* Reviews */}
          <section className="mt-10">
            <h2 className="font-display font-extrabold text-xl mb-3">Reviews</h2>
            <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600">
              {p.review_count > 0
                ? `${p.review_count} reviews — review list component is a TODO; query from \`reviews\` table by product_id.`
                : "No reviews yet. Be the first to review this product."}
            </div>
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
