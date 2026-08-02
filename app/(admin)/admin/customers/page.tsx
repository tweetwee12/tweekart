import { Download } from "lucide-react";
import { getCustomerMasterSheet } from "@/features/admin/server/customerMasterSheet";
import { CustomerMasterSheetTable } from "@/features/admin/components/CustomerMasterSheetTable";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CustomerMasterSheetPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const rows = await getCustomerMasterSheet({ q });

  const totals = rows.reduce(
    (s, r) => ({
      customers: s.customers + 1,
      b2b: s.b2b + (r.role === "b2b_buyer" ? 1 : 0),
      wishlisted: s.wishlisted + r.wishlist_count,
      monthly_spent: s.monthly_spent + r.monthly_spent,
      lifetime_spent: s.lifetime_spent + r.total_spent
    }),
    { customers: 0, b2b: 0, wishlisted: 0, monthly_spent: 0, lifetime_spent: 0 }
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Customer master sheet</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every buyer — B2C and B2B together, no separate sheets. Contact, GST, wishlist, and order spend.
          </p>
        </div>
        <a
          href={`/api/admin/customers/export${q ? `?q=${encodeURIComponent(q)}` : ""}`}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
        >
          <Download size={16} strokeWidth={1.75} />
          Download CSV
        </a>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Stat label="Customers" value={totals.customers.toLocaleString("en-IN")} />
        <Stat label="B2B buyers" value={totals.b2b.toLocaleString("en-IN")} />
        <Stat label="Products wishlisted" value={totals.wishlisted.toLocaleString("en-IN")} />
        <Stat label="Spend this month" value={rupees(totals.monthly_spent)} />
        <Stat label="Lifetime spend" value={rupees(totals.lifetime_spent)} />
      </div>

      <form className="flex gap-2 items-center" action="/admin/customers">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by name, email, phone, or GST…"
          className="h-10 px-3 rounded-md border border-ink-200 text-sm flex-1 max-w-md focus:border-orange-500 outline-none"
        />
        <button
          type="submit"
          className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700"
        >
          Search
        </button>
      </form>

      <CustomerMasterSheetTable rows={rows} />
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
