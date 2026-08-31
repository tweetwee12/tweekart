import Link from "next/link";
import { Download } from "lucide-react";
import { rupees } from "@/lib/format";
import { getSalesMasterSheet, resolveSalesDateRange, type SalesDateRangePreset } from "@/features/admin/server/salesMasterSheet";
import { SalesMasterSheetTable } from "@/features/admin/components/SalesMasterSheetTable";

export const dynamic = "force-dynamic";

const RANGE_PRESETS: Array<{ value: SalesDateRangePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" }
];

type SearchParams = { q?: string; channel?: string; range?: string; from?: string; to?: string };

export default async function SalesMasterSheetPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const channel = (sp.channel === "b2c" || sp.channel === "b2b" ? sp.channel : "all") as "all" | "b2c" | "b2b";
  // Explicit from/to (the custom-range mini-form) takes precedence over the preset.
  const isCustom = !!(sp.from || sp.to);
  const preset: SalesDateRangePreset = isCustom ? "custom" : (RANGE_PRESETS.some(p => p.value === sp.range) ? (sp.range as SalesDateRangePreset) : "today");
  const { from, to } = resolveSalesDateRange(preset, sp.from, sp.to);

  const rows = await getSalesMasterSheet({ from, to, channel, q: q || undefined });

  const totals = rows.reduce(
    (s, r) => ({
      billing: s.billing + r.billing_price,
      platform_charge: s.platform_charge + r.platform_charge,
      b2c: s.b2c + (r.channel === "b2c" ? 1 : 0),
      b2b: s.b2b + (r.channel === "b2b" ? 1 : 0),
      orders: s.orders.add(r.order_no)
    }),
    { billing: 0, platform_charge: 0, b2c: 0, b2b: 0, orders: new Set<string>() }
  );

  const baseQuery = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = { q, channel: channel === "all" ? undefined : channel, range: isCustom ? undefined : preset, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const s = params.toString();
    return s ? `/admin/sales/master-sheet?${s}` : "/admin/sales/master-sheet";
  };
  const exportHref = () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (channel !== "all") params.set("channel", channel);
    if (isCustom) {
      if (sp.from) params.set("from", sp.from);
      if (sp.to) params.set("to", sp.to);
    } else {
      params.set("range", preset);
    }
    return `/api/admin/sales/master-sheet/export?${params.toString()}`;
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Sales master sheet</h1>
          <p className="text-sm text-ink-600 mt-1">
            Every completed sale across the platform — B2C and B2B, every seller and buyer, in one log.
          </p>
        </div>
        <a
          href={exportHref()}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
        >
          <Download size={16} strokeWidth={1.75} />
          Download CSV
        </a>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Stat label="Total billed" value={rupees(totals.billing)} />
        <Stat label="Platform charge" value={rupees(totals.platform_charge)} />
        <Stat label="Orders" value={totals.orders.size.toLocaleString("en-IN")} />
        <Stat label="B2C sales" value={totals.b2c.toLocaleString("en-IN")} />
        <Stat label="B2B sales" value={totals.b2b.toLocaleString("en-IN")} />
      </div>

      <div className="flex flex-wrap gap-2">
        {RANGE_PRESETS.map(p => (
          <Link
            key={p.value}
            href={baseQuery({ range: p.value === "today" ? undefined : p.value, from: undefined, to: undefined })}
            className={`h-9 px-3.5 inline-flex items-center rounded-md text-[13px] font-bold ${
              !isCustom && preset === p.value ? "bg-navy-800 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
            }`}
          >
            {p.label}
          </Link>
        ))}
      </div>

      <form className="flex flex-wrap gap-3 items-end bg-white border border-ink-200 rounded-xl p-3" action="/admin/sales/master-sheet">
        <FormField label="Channel">
          <select name="channel" defaultValue={channel} className={inputCls()}>
            <option value="all">All</option>
            <option value="b2c">B2C</option>
            <option value="b2b">B2B</option>
          </select>
        </FormField>
        <FormField label="From">
          <input type="date" name="from" defaultValue={sp.from ?? ""} className={inputCls()} />
        </FormField>
        <FormField label="To">
          <input type="date" name="to" defaultValue={sp.to ?? ""} className={inputCls()} />
        </FormField>
        <FormField label="Search">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Product, order #, seller, or customer…"
            className={`${inputCls()} w-64`}
          />
        </FormField>
        <button type="submit" className="h-10 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600">
          Filter
        </button>
        <Link href="/admin/sales/master-sheet" className="h-10 px-4 inline-flex items-center text-[13px] font-bold text-ink-600 hover:text-ink-900">
          Reset
        </Link>
      </form>

      <SalesMasterSheetTable rows={rows} />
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

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</span>
      {children}
    </label>
  );
}

function inputCls(): string {
  return "h-10 px-3 rounded-md border border-ink-200 text-sm focus:border-orange-500 outline-none";
}
