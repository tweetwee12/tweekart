import Link from "next/link";
import { listAdminProducts } from "@/features/admin/server";
import { ProductReviewCard } from "@/features/admin/components/ProductReviewCard";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: "pending" | "approved" | "rejected" | "all"; label: string }> = [
  { value: "pending", label: "Pending review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" }
];

export default async function AdminProductsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = (sp.status as "pending" | "approved" | "rejected" | "all") ?? "pending";
  const products = await listAdminProducts(status);

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Product approval</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every approve / reject is audit-logged. Rejecting requires a reason that&apos;s sent to the seller.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600 shrink-0"
        >
          + Add product
        </Link>
      </header>

      <nav className="flex gap-1 border-b border-ink-200">
        {TABS.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/products?status=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {products.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          Nothing here.
        </div>
      ) : status === "pending" ? (
        <div className="space-y-4">
          {products.map(p => (
            // @ts-expect-error nested join shape narrowed by ProductReviewCard
            <ProductReviewCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <ul className="bg-white border border-ink-200 rounded-xl divide-y divide-ink-100">
          {(products as unknown as Array<{ id: string; name: string; approval_status: string; rejection_reason: string | null; seller: { business_name: string } | null }>).map(p => (
            <li key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-semibold">{p.name}</div>
                <div className="text-[12px] text-ink-500">{p.seller?.business_name ?? "—"}</div>
                {p.approval_status === "rejected" && p.rejection_reason && (
                  <p className="text-[12px] text-danger-700 mt-1">Reason: {p.rejection_reason}</p>
                )}
              </div>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                p.approval_status === "approved" ? "bg-success-50 text-success-700" :
                p.approval_status === "rejected" ? "bg-danger-50 text-danger-700" :
                "bg-warning-50 text-warning-700"
              }`}>
                {p.approval_status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
