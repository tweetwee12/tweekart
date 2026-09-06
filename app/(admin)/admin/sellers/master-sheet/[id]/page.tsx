import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSellerMasterSheetDetail } from "@/features/admin/server/sellerMasterSheet";
import { PaymentsChart } from "@/features/seller/components/PaymentsChart";
import { SellerProductsTable } from "@/features/admin/components/SellerProductsTable";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

const statusBadge: Record<string, string> = {
  active: "bg-success-50 text-success-700",
  suspended: "bg-danger-50 text-danger-700",
  pending: "bg-warning-50 text-warning-700"
};

export default async function SellerMasterSheetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const seller = await getSellerMasterSheetDetail(id);
  if (!seller) notFound();

  const address = [seller.address_line1, seller.city, [seller.state, seller.pincode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="space-y-6">
      <Link href="/admin/sellers/master-sheet" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-900">
        <ArrowLeft size={16} strokeWidth={1.75} />
        Back to seller master sheet
      </Link>

      <header className="bg-white border border-ink-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display font-extrabold text-2xl tracking-tight">{seller.business_name}</h1>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[seller.status] ?? "bg-ink-100 text-ink-600"}`}>
              {seller.status}
            </span>
          </div>
          <p className="text-sm text-ink-600 mt-1">Joined {seller.joined_at.slice(0, 10)}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-ink-500">Email</dt>
          <dd className="font-semibold">{seller.email ?? "—"}</dd>
          <dt className="text-ink-500">Phone</dt>
          <dd className="font-semibold">{seller.phone ?? "—"}</dd>
          <dt className="text-ink-500">GST</dt>
          <dd className="font-semibold font-mono">{seller.gst_number ?? "—"}</dd>
          <dt className="text-ink-500">PAN</dt>
          <dd className="font-semibold font-mono">{seller.pan_number ?? "—"}</dd>
          <dt className="text-ink-500">Address</dt>
          <dd className="font-semibold max-w-xs text-right">{address || "—"}</dd>
        </dl>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <div className="text-[12px] font-bold uppercase tracking-wider text-ink-500">Sales this month</div>
          <div className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800">{rupees(seller.monthly_sales)}</div>
        </div>
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <div className="text-[12px] font-bold uppercase tracking-wider text-ink-500">Net to seller this month</div>
          <div className="font-display font-extrabold text-3xl tracking-tight mt-2 text-success-700">{rupees(seller.monthly_net)}</div>
        </div>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base mb-3">Payout history</h2>
        <PaymentsChart payouts={seller.payouts} />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <h2 className="font-display font-extrabold text-base p-5 pb-0">Products ({seller.products.length})</h2>
        <SellerProductsTable products={seller.products} />
      </section>
    </div>
  );
}
