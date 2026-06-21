import { Eye, MousePointerClick, ShoppingCart, CheckCircle2, type LucideIcon } from "lucide-react";
import { getTrafficAnalytics, type TrafficCounts } from "@/features/admin/server";
import { titleizeSlug } from "@/lib/seo";

export const dynamic = "force-dynamic";

const METRICS: { key: keyof TrafficCounts; label: string; icon: LucideIcon }[] = [
  { key: "page_view", label: "Page visits", icon: MousePointerClick },
  { key: "product_view", label: "Product views", icon: Eye },
  { key: "checkout", label: "Checkout visits", icon: ShoppingCart },
  { key: "order_success", label: "Orders completed", icon: CheckCircle2 }
];

export default async function AdminAnalyticsPage() {
  const data = await getTrafficAnalytics();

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
