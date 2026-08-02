import Link from "next/link";
import { Download } from "lucide-react";
import { getProductMasterSheet } from "@/features/admin/server/productMasterSheet";
import { ProductMasterSheetTable } from "@/features/admin/components/ProductMasterSheetTable";

export const dynamic = "force-dynamic";

function isValidDate(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default async function ProductMasterSheetPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();

  const now = new Date();
  const defaultFrom = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const defaultTo = isoDate(now);
  const from = isValidDate(sp.from) ? sp.from : defaultFrom;
  const to = isValidDate(sp.to) ? sp.to : defaultTo;
  const fromIso = new Date(`${from}T00:00:00`).toISOString();
  const toIso = new Date(`${to}T23:59:59`).toISOString();

  const rows = await getProductMasterSheet({ q, from: fromIso, to: toIso });

  const sellerIds = new Set<string>();
  const totals = rows.reduce(
    (s, r) => {
      if (r.seller_business_name) sellerIds.add(r.seller_business_name);
      return {
        products: s.products + 1,
        approved: s.approved + (r.approval_status === "approved" ? 1 : 0),
        pending: s.pending + (r.approval_status === "pending" ? 1 : 0),
        out_of_stock: s.out_of_stock + (r.closing_stock <= 0 ? 1 : 0)
      };
    },
    { products: 0, approved: 0, pending: 0, out_of_stock: 0 }
  );

  const exportQs = new URLSearchParams({ from, to, ...(q ? { q } : {}) }).toString();

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Product master sheet</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every product across every seller — identity, pricing, stock movement, and media in one view.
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
            href={`/api/admin/products/master-sheet/export?${exportQs}`}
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

      <form method="get" className="flex flex-wrap gap-3 items-end bg-white border border-ink-200 rounded-xl p-3">
        <div className="flex-1 min-w-[200px]">
          <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Search</label>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search by product name…"
            className="block mt-1 h-10 px-3 rounded-md border border-ink-200 text-sm w-full focus:border-orange-500 outline-none"
          />
        </div>
        <div>
          <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Stock movement from</label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            max={to}
            className="block mt-1 h-10 px-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </div>
        <div>
          <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">to</label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            min={from}
            className="block mt-1 h-10 px-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </div>
        <button type="submit" className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700">
          Apply
        </button>
        {(q || from !== defaultFrom || to !== defaultTo) && (
          <Link href="/admin/products/master-sheet" className="h-10 inline-flex items-center text-[13px] font-semibold text-ink-600 hover:text-ink-900">
            Reset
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
