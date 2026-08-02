import Link from "next/link";
import { Download } from "lucide-react";
import { getProductMasterSheet } from "@/features/admin/server/productMasterSheet";
import { ProductMasterSheetTable } from "@/features/admin/components/ProductMasterSheetTable";

export const dynamic = "force-dynamic";

export default async function ProductMasterSheetPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const rows = await getProductMasterSheet({ q });

  const sellerIds = new Set<string>();
  const totals = rows.reduce(
    (s, r) => {
      if (r.seller_business_name) sellerIds.add(r.seller_business_name);
      return {
        products: s.products + 1,
        approved: s.approved + (r.approval_status === "approved" ? 1 : 0),
        pending: s.pending + (r.approval_status === "pending" ? 1 : 0),
        out_of_stock: s.out_of_stock + (r.stock <= 0 ? 1 : 0)
      };
    },
    { products: 0, approved: 0, pending: 0, out_of_stock: 0 }
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Product master sheet</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every product across every seller — category, seller code, SKU/HSN, price, and stock in one view.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/products"
            className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
          >
            Review queue
          </Link>
          <a
            href={`/api/admin/products/master-sheet/export${q ? `?q=${encodeURIComponent(q)}` : ""}`}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
          >
            <Download size={16} strokeWidth={1.75} />
            Download CSV
          </a>
        </div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Stat label="Products" value={totals.products.toLocaleString("en-IN")} />
        <Stat label="Sellers" value={sellerIds.size.toLocaleString("en-IN")} />
        <Stat label="Approved" value={totals.approved.toLocaleString("en-IN")} />
        <Stat label="Pending review" value={totals.pending.toLocaleString("en-IN")} />
        <Stat label="Out of stock" value={totals.out_of_stock.toLocaleString("en-IN")} />
      </div>

      <form className="flex gap-2 items-center" action="/admin/products/master-sheet">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by product name…"
          className="h-10 px-3 rounded-md border border-ink-200 text-sm flex-1 max-w-md focus:border-orange-500 outline-none"
        />
        <button type="submit" className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700">
          Search
        </button>
        {q && (
          <Link href="/admin/products/master-sheet" className="text-[13px] font-semibold text-ink-600 hover:text-ink-900">
            Clear
          </Link>
        )}
      </form>

      <ProductMasterSheetTable rows={rows} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-4">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className="font-display font-extrabold text-2xl mt-1 text-navy-800" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}
