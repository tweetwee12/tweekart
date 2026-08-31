import Link from "next/link";
import { Eye, MousePointerClick, ShoppingCart, CheckCircle2, type LucideIcon } from "lucide-react";
import { getTrafficAnalytics, listBehaviorEvents, EVENT_TYPES, type TrafficCounts, type EventType } from "@/features/admin/server";
import { titleizeSlug } from "@/lib/seo";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

export const dynamic = "force-dynamic";

const METRICS: { key: keyof TrafficCounts; label: string; icon: LucideIcon }[] = [
  { key: "page_view", label: "Page visits", icon: MousePointerClick },
  { key: "product_view", label: "Product views", icon: Eye },
  { key: "checkout", label: "Checkout visits", icon: ShoppingCart },
  { key: "order_success", label: "Orders completed", icon: CheckCircle2 }
];

const EVENT_TABS: Array<{ value: EventType | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "page_view", label: "Page visits" },
  { value: "product_view", label: "Product views" },
  { value: "checkout", label: "Checkout" },
  { value: "order_success", label: "Orders" }
];

const eventBadge: Record<EventType, string> = {
  page_view: "bg-ink-100 text-ink-700",
  product_view: "bg-navy-50 text-navy-800",
  checkout: "bg-warning-50 text-warning-700",
  order_success: "bg-success-50 text-success-700"
};

function isEventType(s: string | undefined): s is EventType {
  return (EVENT_TYPES as readonly string[]).includes(s ?? "");
}

export default async function AdminAnalyticsPage({
  searchParams
}: {
  searchParams: Promise<{ event?: string }>;
}) {
  const sp = await searchParams;
  const eventFilter: EventType | "all" = isEventType(sp.event) ? sp.event : "all";

  const [data, events] = await Promise.all([
    getTrafficAnalytics(),
    listBehaviorEvents({ eventType: eventFilter, limit: 200 })
  ]);

  return (
    <div className="space-y-6">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Traffic</h1>

      <Window title="Today" counts={data.today} />
      <Window title="Last 7 days" counts={data.week} />
      <Window title="Last 30 days" counts={data.month} />

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Eye size={18} strokeWidth={1.75} className="text-navy-800" />
          Most viewed products · last 7 days
        </h2>
        {data.topProducts.length === 0 ? (
          <p className="text-sm text-ink-500 mt-3">No product views recorded yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-100">
            {data.topProducts.map(p => (
              <li key={p.path} className="flex items-center justify-between py-2.5">
                <span className="text-sm text-ink-700 truncate pr-4">{productLabel(p.path)}</span>
                <span
                  className="font-display font-extrabold text-navy-800 shrink-0"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {p.views.toLocaleString("en-IN")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="font-display font-extrabold text-lg">Customer behavior</h2>
          <div className="text-[12px] text-ink-500">{events.length} most recent, capped at 200</div>
        </div>

        <nav className="flex flex-wrap gap-1 border-b border-ink-200">
          {EVENT_TABS.map(t => {
            const active = eventFilter === t.value;
            const href = t.value === "all" ? "/admin/analytics" : `/admin/analytics?event=${t.value}`;
            return (
              <Link
                key={t.value}
                href={href}
                className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                  active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>

        {events.length === 0 ? (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
            No events recorded yet.
          </div>
        ) : (
          <>
            {/* Mobile: stacked cards */}
            <DataCardList>
              {events.map(e => (
                <DataCard key={`m-${e.id}`}>
                  <DataCardHeader trailing={
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${eventBadge[e.event_type]}`}>
                      {e.event_type.replace(/_/g, " ")}
                    </span>
                  }>
                    <div className="text-[12px] text-ink-500">{new Date(e.created_at).toLocaleString("en-IN")}</div>
                  </DataCardHeader>
                  <DataCardRow label="Customer">{e.user_email ?? (e.user_id ? `${e.user_id.slice(0, 8)}…` : "Guest")}</DataCardRow>
                  <DataCardRow label="Page"><span className="break-words">{e.path}</span></DataCardRow>
                </DataCard>
              ))}
            </DataCardList>

            {/* Desktop: raw table */}
            <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-4 py-2.5">When</th>
                    <th className="text-left px-4 py-2.5">Customer</th>
                    <th className="text-left px-4 py-2.5">Event</th>
                    <th className="text-left px-4 py-2.5">Page</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {events.map(e => (
                    <tr key={e.id}>
                      <td className="px-4 py-3 text-[12px] text-ink-600 whitespace-nowrap">
                        {new Date(e.created_at).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        {e.user_email ?? (e.user_id ? <span className="font-mono text-ink-500">{e.user_id.slice(0, 8)}…</span> : <span className="text-ink-400">Guest</span>)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${eventBadge[e.event_type]}`}>
                          {e.event_type.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-ink-700 max-w-[420px] truncate" title={e.path}>
                        {e.path}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// "/products/dell-xps-13" -> "Dell Xps 13"; other paths shown as-is.
function productLabel(path: string): string {
  const slug = path.replace(/^\/products\//, "");
  return slug && slug !== path ? titleizeSlug(slug) : path;
}

function Window({ title, counts }: { title: string; counts: TrafficCounts }) {
  return (
    <section>
      <div className="text-[12px] font-bold uppercase tracking-wider text-ink-600 mb-2">{title}</div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {METRICS.map(({ key, label, icon: Icon }) => (
          <div key={key} className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
              <Icon size={14} strokeWidth={1.75} />
              {label}
            </div>
            <div
              className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {counts[key].toLocaleString("en-IN")}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
