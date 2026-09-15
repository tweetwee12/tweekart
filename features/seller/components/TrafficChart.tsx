import type { SellerTrafficPoint } from "../types";

// Views, clicks and orders on one timeline. Pure CSS/flex bars with no charting
// dependency, matching GrowthChart and PaymentsChart.
//
// Views and clicks share a scale because they are the same kind of thing, and
// the gap between them IS the message: tall views over short clicks means
// people are reaching the listing without browsing on. Orders are counted in
// ones against traffic in hundreds, so they get their own scale — otherwise a
// real day's sales renders as an invisible sliver. The caption says so, because
// an unlabelled second scale is a lie.
//
// Colours follow PaymentsChart: navy for the primary series, ink for the
// secondary, success green for the outcome. Orange stays reserved for CTAs.

function label(iso: string, bucket: "day" | "month"): string {
  const d = new Date(iso);
  return bucket === "month"
    ? d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" })
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function Swatch({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`w-2.5 h-2.5 rounded-sm ${className}`} aria-hidden />
      {children}
    </span>
  );
}

export function TrafficChart({
  series,
  bucket
}: {
  series: SellerTrafficPoint[];
  bucket: "day" | "month";
}) {
  const hasTraffic = series.some(p => p.views > 0 || p.clicks > 0 || p.orders > 0);
  if (!hasTraffic) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="font-semibold text-ink-700">No traffic in this period</p>
        <p className="text-sm text-ink-500 mt-1">
          Views and clicks chart here once shoppers start reaching your listings.
        </p>
      </div>
    );
  }

  const maxTraffic = Math.max(...series.map(p => Math.max(p.views, p.clicks)), 1);
  const maxOrders = Math.max(...series.map(p => p.orders), 1);
  // Label every Nth bar so a 30-day axis doesn't overlap into mush.
  const labelEvery = Math.max(1, Math.ceil(series.length / 10));
  const pct = (value: number, max: number) => (value > 0 ? Math.max(Math.round((value / max) * 100), 3) : 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4 mb-3 text-[12px] font-semibold text-ink-600">
        <Swatch className="bg-navy-800">Views</Swatch>
        <Swatch className="bg-ink-300">Clicks</Swatch>
        <Swatch className="bg-success-600">Orders</Swatch>
      </div>

      <div
        className="flex items-end gap-1 h-52 overflow-x-auto"
        role="img"
        aria-label="Views, clicks and orders over the selected period"
      >
        {series.map((p, i) => (
          <div
            key={p.date}
            className="flex-1 min-w-[14px] h-full flex flex-col items-center justify-end gap-1.5 group relative"
          >
            <div className="w-full flex-1 flex items-end justify-center gap-[2px]">
              <div
                className={`flex-1 max-w-[14px] rounded-t ${p.views > 0 ? "bg-navy-800" : "bg-ink-100"}`}
                style={{ height: `${Math.max(pct(p.views, maxTraffic), 2)}%` }}
              />
              <div
                className={`flex-1 max-w-[14px] rounded-t ${p.clicks > 0 ? "bg-ink-300" : "bg-ink-100"}`}
                style={{ height: `${Math.max(pct(p.clicks, maxTraffic), 2)}%` }}
              />
              <div
                className={`flex-1 max-w-[14px] rounded-t ${p.orders > 0 ? "bg-success-600" : "bg-ink-100"}`}
                style={{ height: `${Math.max(pct(p.orders, maxOrders), 2)}%` }}
              />
            </div>
            <span className="text-[10px] text-ink-500 whitespace-nowrap truncate w-full text-center">
              {i % labelEvery === 0 ? label(p.date, bucket) : ""}
            </span>
            <span className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-md bg-navy-900 px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              {label(p.date, bucket)} · {p.views} view{p.views === 1 ? "" : "s"} · {p.clicks} click
              {p.clicks === 1 ? "" : "s"} · {p.orders} order{p.orders === 1 ? "" : "s"}
            </span>
          </div>
        ))}
      </div>
      <p className="text-[12px] text-ink-500 mt-3">
        Views and clicks share one scale. Orders are scaled separately so a single sale still shows.
      </p>
    </div>
  );
}
