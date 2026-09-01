import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Package } from "lucide-react";
import { getCategoryDetail, getCategoryProducts } from "@/features/admin/server/categories";
import { rupees } from "@/lib/format";
import { ProductImage } from "@/features/products/components/ProductImage";

export const dynamic = "force-dynamic";

const statusBadge: Record<string, string> = {
  approved: "bg-success-50 text-success-700",
  rejected: "bg-danger-50 text-danger-700",
  pending: "bg-warning-50 text-warning-700"
};

export default async function AdminCategoryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [category, products] = await Promise.all([getCategoryDetail(id), getCategoryProducts(id)]);
  if (!category) notFound();

  return (
    <div className="space-y-6">
      <Link
        href="/admin/categories"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-900"
      >
        <ArrowLeft size={16} strokeWidth={1.75} />
        Back to categories
      </Link>

      <header className="bg-white border border-ink-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-lg overflow-hidden bg-orange-50 flex items-center justify-center shrink-0 border border-ink-100">
            {category.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={category.image_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <Package size={22} strokeWidth={1.75} className="text-orange-600" />
            )}
          </span>
          <div>
            {category.parent && (
              <div className="text-[12px] text-ink-500 font-semibold">{category.parent.name} /</div>
            )}
            <h1 className="font-display font-extrabold text-2xl tracking-tight">{category.name}</h1>
            <div className="font-mono text-[12px] text-ink-500">{category.slug}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[12px] uppercase tracking-wider text-ink-500 font-bold">Commission</div>
          <div className="text-xl font-extrabold" style={{ fontVariantNumeric: "tabular-nums" }}>
            {category.commission_pct}%
          </div>
        </div>
      </header>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-xl tracking-tight">
          Products ({products.length})
        </h2>

        {products.length === 0 ? (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
            No products in this category yet.
          </div>
        ) : (
          <div className="bg-white border border-ink-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-[var(--bg-page)] text-[11px] uppercase tracking-wider text-ink-600">
                  <tr>
                    <th className="text-left font-bold px-4 py-2.5">Product</th>
                    <th className="text-right font-bold px-4 py-2.5">Price</th>
                    <th className="text-right font-bold px-4 py-2.5">Stock</th>
                    <th className="text-left font-bold px-4 py-2.5">Status</th>
                    <th className="text-right font-bold px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {products.map(p => (
                    <tr key={p.id} className="hover:bg-[var(--bg-page)]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                            {p.images?.[0] && (
                              <ProductImage
                                src={p.images[0]}
                                alt=""
                                width={44}
                                height={44}
                                fill
                                className="object-contain p-1"
                                sizes="44px"
                              />
                            )}
                          </div>
                          <div className="font-semibold truncate max-w-[320px]">{p.name}</div>
                        </div>
                      </td>
                      <td
                        className="px-4 py-3 text-right font-semibold"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {rupees(p.price)}
                      </td>
                      <td
                        className="px-4 py-3 text-right font-semibold"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        <span className={p.stock <= 0 ? "text-danger-700" : "text-ink-700"}>{p.stock}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                            statusBadge[p.approval_status] ?? "bg-ink-100 text-ink-600"
                          }`}
                        >
                          {p.approval_status}
                        </span>
                        {!p.visible && (
                          <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-ink-100 text-ink-500">
                            Hidden
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/admin/products/${p.id}/edit`}
                          className="inline-flex items-center h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
                        >
                          Edit
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
