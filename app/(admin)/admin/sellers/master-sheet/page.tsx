import { Download } from "lucide-react";
import { getSellerMasterSheet } from "@/features/admin/server/sellerMasterSheet";
import { SellerMasterSheetTable } from "@/features/admin/components/SellerMasterSheetTable";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function SellerMasterSheetPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const rows = await getSellerMasterSheet({ q });

  const totals = rows.reduce(
    (s, r) => ({
      sellers: s.sellers + 1,
      active_products: s.active_products + r.products_active,
      pending_products: s.pending_products + r.products_pending,
      monthly_sales: s.monthly_sales + r.monthly_sales,
      pending_payouts: s.pending_payouts + r.payouts_pending,
      returns: s.returns + r.returns_count
    }),
    { sellers: 0, active_products: 0, pending_products: 0, monthly_sales: 0, pending_payouts: 0, returns: 0 }
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Seller master sheet</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every seller — contact, products, inventory, this month&apos;s sales, payouts, and returns — in one view.
          </p>
        </div>
        <a
          href={`/api/admin/sellers/master-sheet/export${q ? `?q=${encodeURIComponent(q)}` : ""}`}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
        >
          <Download size={16} strokeWidth={1.75} />
          Download CSV
        </a>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label="Sellers" value={totals.sellers.toLocaleString("en-IN")} />
        <Stat label="Active listings" value={totals.active_products.toLocaleString("en-IN")} />
        <Stat label="Pending listings" value={totals.pending_products.toLocaleString("en-IN")} />
        <Stat label="Sales this month" value={rupees(totals.monthly_sales)} />
        <Stat label="Payouts owed" value={rupees(totals.pending_payouts)} />
        <Stat label="Returns filed" value={totals.returns.toLocaleString("en-IN")} />
      </div>

      <form className="flex gap-2 items-center" action="/admin/sellers/master-sheet">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by business name, email, phone, or GST…"
          className="h-10 px-3 rounded-md border border-ink-200 text-sm flex-1 max-w-md focus:border-orange-500 outline-none"
        />
        <button
          type="submit"
          className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700"
        >
          Search
        </button>
      </form>

      <SellerMasterSheetTable rows={rows} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl px-4 py-3">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className="text-lg font-display font-extrabold text-ink-900 mt-0.5" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}
