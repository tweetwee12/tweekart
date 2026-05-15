import Link from "next/link";
import { listAuditLogs } from "@/features/admin/server";

export const dynamic = "force-dynamic";

const ENTITY_TABS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All" },
  { value: "product", label: "Products" },
  { value: "seller", label: "Sellers / users" },
  { value: "seller_application", label: "Applications" },
  { value: "order", label: "Orders" },
  { value: "b2b_order", label: "B2B orders" },
  { value: "b2b_payment", label: "B2B payments" },
  { value: "payout", label: "Payouts" },
  { value: "agent_withdrawal", label: "Agent withdrawals" },
  { value: "cms_section", label: "CMS" },
  { value: "banner", label: "Banners" },
  { value: "refund", label: "Refunds" }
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
  status_override:   "bg-warning-50 text-warning-700",
  process:           "bg-warning-50 text-warning-700",
  cms_toggle:        "bg-ink-100 text-ink-700",
  cms_reorder:       "bg-ink-100 text-ink-700"
};

export default async function AdminAuditPage({
  searchParams
}: {
  searchParams: Promise<{ entity?: string }>;
}) {
  const sp = await searchParams;
  const entity = sp.entity ?? "all";
  const logs = await listAuditLogs({
    entity_type: entity === "all" ? undefined : entity,
    limit: 200
  });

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
              href={t.value === "all" ? "/admin/audit" : `/admin/audit?entity=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {logs.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          Nothing logged here yet.
        </div>
      ) : (
        <div className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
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
      )}
    </div>
  );
}
