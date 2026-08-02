import Link from "next/link";
import { listAuditLogs } from "@/features/admin/server";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

export const dynamic = "force-dynamic";

const ENTITY_TABS: Array<{ value: string; label: string }> = [
  { value: "all",                label: "All" },
  { value: "product",            label: "Products" },
  { value: "seller",             label: "Sellers / users" },
  { value: "seller_application", label: "Seller apps" },
  { value: "b2b_application",    label: "B2B apps" },
  { value: "order",              label: "Orders" },
  { value: "b2b_order",          label: "B2B orders" },
  { value: "b2b_payment",        label: "B2B payments" },
  { value: "payout",             label: "Payouts" },
  { value: "agent_withdrawal",   label: "Agent withdrawals" },
  { value: "return",             label: "Returns" },
  { value: "refund",             label: "Refunds" },
  { value: "coupon",             label: "Coupons" },
  { value: "review",             label: "Reviews" },
  { value: "cms_section",        label: "CMS" },
  { value: "banner",             label: "Banners" },
  { value: "gst_rate_reference", label: "GST rates" }
];

const actionBadge: Record<string, string> = {
  approve:           "bg-success-50 text-success-700",
  unsuspend:         "bg-success-50 text-success-700",
  mark_paid:         "bg-success-50 text-success-700",
  verify_payment:    "bg-success-50 text-success-700",
  reject:            "bg-danger-50 text-danger-700",
  suspend:           "bg-danger-50 text-danger-700",
  refund_initiated:  "bg-danger-50 text-danger-700",
  banner_delete:     "bg-danger-50 text-danger-700",
  coupon_delete:     "bg-danger-50 text-danger-700",
  gst_rate_delete:   "bg-danger-50 text-danger-700",
  status_override:   "bg-warning-50 text-warning-700",
  process:           "bg-warning-50 text-warning-700",
  cms_toggle:        "bg-ink-100 text-ink-700",
  cms_reorder:       "bg-ink-100 text-ink-700"
};

function isValidDate(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export default async function AdminAuditPage({
  searchParams
}: {
  searchParams: Promise<{ entity?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const entity = sp.entity ?? "all";
  const from = isValidDate(sp.from) ? sp.from : undefined;
  const to   = isValidDate(sp.to)   ? sp.to   : undefined;

  const logs = await listAuditLogs({
    entity_type: entity === "all" ? undefined : entity,
    from,
    to,
    limit: 200
  });

  // Build the entity-tab href so the date range survives a tab switch.
  const dateQs = [
    from ? `from=${from}` : null,
    to   ? `to=${to}`     : null
  ].filter(Boolean).join("&");
  const entityHref = (value: string) => {
    const params = [
      value === "all" ? null : `entity=${value}`,
      dateQs || null
    ].filter(Boolean).join("&");
    return params ? `/admin/audit?${params}` : "/admin/audit";
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Audit log</h1>
        <p className="text-sm text-ink-600 mt-1">
          Every approve, reject, suspend, refund, and CMS change. Newest first, capped at 200.
        </p>
      </header>

      <nav className="flex flex-wrap gap-1 border-b border-ink-200">
        {ENTITY_TABS.map(t => {
          const active = entity === t.value;
          return (
            <Link
              key={t.value}
              href={entityHref(t.value)}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <form method="get" className="flex flex-wrap items-end gap-3 bg-white border border-ink-200 rounded-xl p-4">
        {entity !== "all" && <input type="hidden" name="entity" value={entity} />}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">From</span>
          <input
            type="date"
            name="from"
            defaultValue={from ?? ""}
            className="h-10 px-3 rounded-md border border-ink-200 bg-white text-sm"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">To</span>
          <input
            type="date"
            name="to"
            defaultValue={to ?? ""}
            className="h-10 px-3 rounded-md border border-ink-200 bg-white text-sm"
          />
        </label>
        <button
          type="submit"
          className="h-10 px-4 rounded-md bg-navy-800 text-white font-bold text-sm hover:bg-navy-700"
        >
          Apply
        </button>
        {(from || to) && (
          <Link
            href={entity === "all" ? "/admin/audit" : `/admin/audit?entity=${entity}`}
            className="h-10 px-3 inline-flex items-center rounded-md text-sm font-semibold text-ink-700 hover:bg-ink-100"
          >
            Clear dates
          </Link>
        )}
        <div className="ml-auto text-[12px] text-ink-500 self-center">
          {logs.length} {logs.length === 1 ? "entry" : "entries"}
        </div>
      </form>

      {logs.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          Nothing logged in this range.
        </div>
      ) : (
        <>
        {/* Mobile: stacked cards */}
        <DataCardList>
          {logs.map(l => {
            const payloadText = Object.keys(l.payload).length === 0
              ? "—"
              : Object.entries(l.payload)
                  .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
                  .join(" · ");
            return (
              <DataCard key={`m-${l.id}`}>
                <DataCardHeader trailing={
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${actionBadge[l.action] ?? "bg-ink-100 text-ink-700"}`}>
                    {l.action}
                  </span>
                }>
                  <div className="font-semibold">{l.entity_type}</div>
                  {l.entity_id && <div className="text-[11px] text-ink-500 font-mono">{l.entity_id.slice(0, 8)}…</div>}
                </DataCardHeader>
                <DataCardRow label="When">{new Date(l.created_at).toLocaleString("en-IN")}</DataCardRow>
                <DataCardRow label="Actor">
                  <div className="text-right">
                    <div className="font-semibold">{l.actor_email ?? "—"}</div>
                    <div className="text-[11px] text-ink-500 font-mono">{l.actor_user_id.slice(0, 8)}…</div>
                  </div>
                </DataCardRow>
                <DataCardRow label="Details"><span className="break-words">{payloadText}</span></DataCardRow>
              </DataCard>
            );
          })}
        </DataCardList>

        {/* Desktop: table */}
        <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-2.5">When</th>
                <th className="text-left px-4 py-2.5">Actor</th>
                <th className="text-left px-4 py-2.5">Action</th>
                <th className="text-left px-4 py-2.5">Entity</th>
                <th className="text-left px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {logs.map(l => {
                const payloadText = Object.keys(l.payload).length === 0
                  ? "—"
                  : Object.entries(l.payload)
                      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
                      .join(" · ");
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-3 text-[12px] text-ink-600 whitespace-nowrap">
                      {new Date(l.created_at).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-[12px]">
                      <div className="font-semibold">{l.actor_email ?? "—"}</div>
                      <div className="text-ink-500 font-mono">{l.actor_user_id.slice(0, 8)}…</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${actionBadge[l.action] ?? "bg-ink-100 text-ink-700"}`}>
                        {l.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[12px]">
                      <div className="font-semibold">{l.entity_type}</div>
                      {l.entity_id && (
                        <div className="text-ink-500 font-mono">{l.entity_id.slice(0, 8)}…</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[12px] text-ink-700 max-w-[420px] truncate" title={payloadText}>
                      {payloadText}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
