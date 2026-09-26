import Link from "next/link";
import { BellRing, Download, IndianRupee, MousePointerClick, Percent, Send, ShoppingBag } from "lucide-react";
import {
  FAILURE_LABEL,
  getPushStats,
  minutesLabel,
  parseRange,
  parseWindow,
  pct,
  RANGES,
  typeLabel,
  typeOutcome,
  UNINSTALL_CODES,
  WINDOWS,
  windowLabel,
  type PushStats
} from "@/features/notifications/push-analytics";
import { Card, Empty, FunnelBars, Kpi, Legend, MiniStat, Segmented } from "@/features/admin/components/PushAnalyticsUi";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = { orders: "Orders", offers: "Offers", payments: "Payments", account: "Account" };
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const dateTime = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const shortDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function AdminPushAnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string; window?: string }> }) {
  const sp = await searchParams;
  const days = parseRange(sp.days);
  const win = parseWindow(sp.window);
  const s = await getPushStats(days, win);
  const t = s.totals;
  const a = s.attribution;
  const href = (d: number, w: number) => `/admin/push/analytics?days=${d}&window=${w}`;

  // Delivery is only known for pushes sent since tracking began (migration 080).
  const pushed = t.tracked - t.no_device;
  const orders = a.direct_orders + a.assisted_orders;
  const uninstalls = s.failures.filter(f => UNINSTALL_CODES.has(f.code)).reduce((n, f) => n + f.count, 0);
  const series = everyDay(s.daily, days);
  const peak = Math.max(1, ...series.map(d => d.sent));

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Push analytics</h1>
          <p className="text-sm text-ink-600 mt-1">
            What app notifications achieve: who they reached, who tapped, and the orders and revenue that followed. Send campaigns from{" "}
            <Link href="/admin/push" className="font-semibold text-orange-700 hover:underline">App push</Link>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Date range" options={RANGES.map(r => ({ value: r, text: `${r} days` }))} current={days} href={d => href(d, win)} />
          <Segmented label="Attribution window" options={WINDOWS.map(w => ({ value: w, text: w === 24 ? "24 h" : `${w / 24} d` }))} current={win} href={w => href(days, w)} />
          <a
            href={`/api/admin/push/analytics/export?days=${days}&window=${win}`}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-300 bg-white text-[13px] font-bold text-ink-800 hover:bg-ink-100"
          >
            <Download size={14} strokeWidth={2} /> Export CSV
          </a>
        </div>
        <p className="text-[12px] text-ink-500">
          An order counts for a notification when it is placed within {windowLabel(win)}: <b>direct</b> after the customer tapped it, <b>assisted</b> when it reached
          their phone but was not tapped. Revenue is net of cancellations and refunds.
        </p>
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        <Kpi icon={Send} label="Sent" value={fmt(t.sent)} sub={`to ${fmt(t.recipients)} customer${t.recipients === 1 ? "" : "s"}`} />
        <Kpi icon={BellRing} label="Reached a phone" value={pct(t.delivered, pushed)} sub={pushed > 0 ? `${fmt(t.delivered)} of ${fmt(pushed)} pushed` : "No tracked pushes yet"} />
        <Kpi icon={MousePointerClick} label="Open rate" value={pct(t.opened, t.tracked)} sub={`${fmt(t.opened)} opened · median ${minutesLabel(t.median_open_minutes)}`} />
        <Kpi icon={ShoppingBag} label="Orders" value={fmt(orders)} sub={`${a.direct_orders} direct · ${a.assisted_orders} assisted`} />
        <Kpi icon={IndianRupee} label="Revenue (net)" value={rupees(a.direct_net + a.assisted_net)} sub={`${rupees(a.direct_net)} direct · gross ${rupees(a.gross)}`} />
        <Kpi icon={Percent} label="Conversion" value={pct(a.direct_orders, t.opened)} sub="direct orders ÷ opens" />
      </section>

      <section className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        <MiniStat label="Device sends" value={fmt(t.device_sends)} sub={`${fmt(t.device_failed)} failed`} />
        <MiniStat label="No app installed" value={fmt(t.no_device)} sub="saved to the centre only" />
        <MiniStat label="Est. uninstalls" value={fmt(uninstalls)} sub="devices Google reported gone" />
        <MiniStat label="Active devices" value={fmt(s.devices.active_30d)} sub={`of ${fmt(s.devices.devices)} registered`} />
        <MiniStat label="Offers opt-out" value={pct(s.prefs.offers_off, s.devices.users)} sub={`${s.prefs.offers_off} of ${s.devices.users} app customers`} />
        <MiniStat label="Cancelled / refunded" value={fmt(a.lost)} sub="attributed orders not earned" />
      </section>

      {t.tracked < t.sent && (
        <p className="text-[13px] text-ink-600 bg-ink-50 border border-ink-200 rounded-md px-3 py-2">
          Delivery and taps are tracked from 26 Sep 2026 (taps from app 2.0.1, the funnel from 2.0.2). The {fmt(t.sent - t.tracked)} older notification
          {t.sent - t.tracked === 1 ? "" : "s"} in this range count as sent only and show “—”.
        </p>
      )}

      <Card
        title="Daily performance"
        action={
          <div className="flex items-center gap-4 text-[12px] text-ink-600">
            <Legend className="bg-orange-200" label="Sent" />
            <Legend className="bg-orange-500" label="Opened" />
          </div>
        }
      >
        {t.sent === 0 ? (
          <Empty>Nothing sent in the last {days} days.</Empty>
        ) : (
          <>
            <div className={`flex items-end h-44 ${days > 30 ? "gap-px" : "gap-1"}`}>
              {series.map(d => (
                <div
                  key={d.day}
                  className="flex-1 min-w-[2px] flex flex-col items-center gap-1 h-full justify-end group"
                  title={`${d.day}: ${d.sent} sent, ${d.tracked ? `${d.delivered} reached a phone, ` : ""}${d.opened} opened, ${d.orders ?? 0} direct orders (${rupees(d.revenue ?? 0)})`}
                >
                  <div className="text-[10px] font-bold text-ink-600 opacity-0 group-hover:opacity-100">{d.sent || ""}</div>
                  <div className="w-full rounded-t bg-orange-200 relative" style={{ height: `${(d.sent / peak) * 100}%` }}>
                    <div className="absolute bottom-0 inset-x-0 rounded-t bg-orange-500" style={{ height: `${d.sent ? (d.opened / d.sent) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-ink-500 mt-2">
              <span>{shortDay.format(new Date(series[0]!.day))}</span>
              <span>{shortDay.format(new Date(series[series.length - 1]!.day))}</span>
            </div>
          </>
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Notification → order funnel" sub={`Every notification in the range. Product steps are counted once per tapped notification, for 24 hours after the tap.`}>
          <FunnelBars
            steps={[
              { label: "Reached a phone", value: t.delivered },
              { label: "Opened", value: t.opened },
              { label: "Viewed a product", value: s.funnel.product_view },
              { label: "Added to cart", value: s.funnel.add_to_cart },
              { label: "Started checkout", value: s.funnel.checkout_started },
              { label: "Ordered (direct)", value: a.direct_orders, note: `${rupees(a.direct_net)} net · ${rupees(a.direct_gross)} gross` }
            ]}
          />
        </Card>
        <Card title="Best time to send" sub="Pushes by IST weekday and hour of sending. Darker = higher open rate; hover for numbers.">
          <Heatmap cells={s.heatmap} />
        </Card>
      </div>

      <Card title="Marketing campaigns" sub="Tap a campaign for its full report.">
        {s.campaigns.length === 0 ? (
          <Empty>No campaigns in the last {days} days.</Empty>
        ) : (
          <Table
            head={["Campaign", "Sent at", "Sent", "Reached", "Opened", "Open rate", "Orders", "Revenue", "Conv."]}
            rows={s.campaigns.map(c => [
              <Link key="t" href={`/admin/push/analytics/campaigns/${encodeURIComponent(c.id)}?window=${win}`} className="flex items-center gap-2 group">
                {c.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image_url} alt="" className="w-12 h-6 rounded object-cover shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block font-semibold truncate max-w-[260px] group-hover:text-orange-700 group-hover:underline">{c.title}</span>
                  {c.route && <span className="block text-[11px] text-ink-500 font-mono truncate max-w-[260px]">{c.route}</span>}
                </span>
              </Link>,
              <span key="d" className="whitespace-nowrap text-ink-600">{dateTime.format(new Date(c.sent_at))}</span>,
              c.sent,
              reached(c),
              c.opened,
              <b key="o">{pct(c.opened, c.tracked)}</b>,
              `${c.direct_orders}${c.assisted_orders ? ` +${c.assisted_orders}` : ""}`,
              rupees(c.net),
              pct(c.direct_orders, c.opened)
            ])}
            numeric={[2, 3, 4, 5, 6, 7, 8]}
          />
        )}
        <p className="text-[11px] text-ink-500 mt-2">Orders: direct +assisted. Revenue: net, both kinds. Conv.: direct orders ÷ opens.</p>
      </Card>

      <Card title="Automated & transactional notifications" sub="Each trigger on its own, with what it achieved.">
        {s.by_type.length === 0 ? (
          <Empty>Nothing sent in the last {days} days.</Empty>
        ) : (
          <Table
            head={["Type", "Tab", "Sent", "Reached", "Opened", "Open rate", "Result", "Last sent"]}
            rows={s.by_type.map(r => [
              <b key="t">{typeLabel(r.type)}</b>,
              <span key="c" className="text-ink-600">{CATEGORY_LABEL[r.category] ?? r.category}</span>,
              r.sent,
              reached(r),
              r.opened,
              <b key="o">{pct(r.opened, r.tracked)}</b>,
              <span key="r" className="whitespace-nowrap">{typeOutcome(r, rupees)}</span>,
              <span key="l" className="whitespace-nowrap text-ink-600">{dateTime.format(new Date(r.last_sent))}</span>
            ])}
            numeric={[2, 3, 4, 5]}
          />
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="New vs returning customers" sub="Returning = had an order before the notification.">
          {s.cohorts.length === 0 ? (
            <Empty>No data yet.</Empty>
          ) : (
            <Table
              head={["Cohort", "Customers", "Sent", "Open rate", "Orders", "Revenue"]}
              rows={s.cohorts.map(c => [
                <b key="c">{c.cohort === "new" ? "New" : "Returning"}</b>,
                c.users,
                c.sent,
                pct(c.opened, c.tracked),
                `${c.direct_orders}${c.assisted_orders ? ` +${c.assisted_orders}` : ""}`,
                rupees(c.net)
              ])}
              numeric={[1, 2, 3, 4, 5]}
              min={0}
            />
          )}
        </Card>
        <Card title="Frequency & fatigue" sub={`Notifications each customer got in ${days} days. Falling open rates at higher counts mean too many.`}>
          {s.frequency.length === 0 ? (
            <Empty>No data yet.</Empty>
          ) : (
            <Table
              head={["Per customer", "Customers", "Sent", "Open rate"]}
              rows={s.frequency.map(f => [<b key="b">{f.bucket}</b>, f.users, f.sent, pct(f.opened, f.tracked)])}
              numeric={[1, 2, 3]}
              min={0}
            />
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card title="Delivery failures" sub="Why Google refused a device. Removed devices are cleaned up automatically.">
          {s.failures.length === 0 ? (
            <Empty>No failures recorded.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {s.failures.map(f => (
                <li key={f.code} className="flex justify-between gap-3">
                  <span>
                    {FAILURE_LABEL[f.code] ?? f.code}
                    <span className="block text-[11px] text-ink-500 font-mono">{f.code}</span>
                  </span>
                  <b className="tabular-nums">{f.count}</b>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Devices & app versions" sub={`${s.devices.new_in_range} new in ${days} days · ${s.devices.active_30d} active in 30 days`}>
          <Bars rows={[...s.devices.platforms.map(p => ({ label: p.platform === "android" ? "Android" : p.platform, value: p.devices }))]} total={s.devices.devices} />
          <div className="border-t border-ink-100 my-3" />
          <Bars rows={s.devices.versions.map(v => ({ label: v.version, value: v.devices, mono: true }))} total={s.devices.devices} />
        </Card>
        <Card title="Opted out" sub="Order, payment and security updates always go out.">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt>Turned off offers (campaigns)</dt>
              <dd className="tabular-nums font-bold">{s.prefs.offers_off}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Turned off reminders (cart, wishlist, reviews)</dt>
              <dd className="tabular-nums font-bold">{s.prefs.reminders_off}</dd>
            </div>
          </dl>
          <p className="text-[12px] text-ink-500 mt-3">A rising offers opt-out means campaigns are too frequent or not relevant enough.</p>
        </Card>
      </div>
    </div>
  );
}

function fmt(n: number): string {
  return Number(n ?? 0).toLocaleString("en-IN");
}

/** Reached count, or "—" for rows sent before delivery was tracked. */
function reached(r: { tracked: number; delivered: number }): string {
  return r.tracked > 0 ? String(r.delivered) : "—";
}

/** One entry per IST day in the range, oldest first, zeros where nothing was sent. */
function everyDay(daily: PushStats["daily"], days: number): PushStats["daily"] {
  const byDay = new Map(daily.map(d => [d.day, d]));
  const todayIst = new Date(Date.now() + 5.5 * 3_600_000);
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(todayIst.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return byDay.get(day) ?? { day, sent: 0, tracked: 0, delivered: 0, opened: 0, orders: 0, revenue: 0 };
  });
}

function Table({ head, rows, numeric, min = 720 }: { head: string[]; rows: React.ReactNode[][]; numeric: number[]; min?: number }) {
  const right = new Set(numeric);
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full text-sm" style={{ minWidth: min || undefined }}>
        <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`pb-2 ${right.has(i) ? "text-right" : "text-left"} ${i ? "pl-3" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, i) => (
                <td key={i} className={`py-2 ${right.has(i) ? "text-right tabular-nums" : ""} ${i ? "pl-3" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Heatmap({ cells }: { cells: PushStats["heatmap"] }) {
  const at = new Map(cells.map(c => [`${c.dow}-${c.hour}`, c]));
  if (!cells.some(c => c.sent > 0)) return <Empty>No tracked pushes yet.</Empty>;
  return (
    <div>
      <div>
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: "28px repeat(24, minmax(0, 1fr))" }}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-[9px] text-ink-500 text-center">{h % 6 === 0 ? h : ""}</span>
          ))}
          {DOW.map((d, di) => (
            <Row key={d} label={d}>
              {Array.from({ length: 24 }, (_, h) => {
                const c = at.get(`${di + 1}-${h}`);
                const rate = c && c.sent ? c.opened / c.sent : 0;
                return (
                  <span
                    key={h}
                    className={`h-4 sm:h-5 rounded-[2px] ${!c || !c.sent ? "bg-ink-100" : ""}`}
                    style={c && c.sent ? { background: `rgba(234, 88, 12, ${0.15 + rate * 0.85})` } : undefined}
                    title={c && c.sent ? `${d} ${h}:00 — ${c.sent} sent, ${c.opened} opened (${pct(c.opened, c.sent)})` : `${d} ${h}:00 — nothing sent`}
                  />
                );
              })}
            </Row>
          ))}
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="text-[11px] text-ink-600 font-semibold self-center">{label}</span>
      {children}
    </>
  );
}

function Bars({ rows, total }: { rows: Array<{ label: string; value: number; mono?: boolean }>; total: number }) {
  if (rows.length === 0) return <Empty>No devices registered yet.</Empty>;
  return (
    <ul className="space-y-2">
      {rows.map(r => (
        <li key={r.label} className="text-sm">
          <div className="flex justify-between gap-3">
            <span className={`font-semibold ${r.mono ? "font-mono" : ""}`}>{r.label}</span>
            <span className="tabular-nums text-ink-600">
              {r.value} · {pct(r.value, total)}
            </span>
          </div>
          <div className="h-1.5 rounded-pill bg-ink-100 mt-1">
            <div className="h-full rounded-pill bg-navy-800" style={{ width: `${(r.value / Math.max(1, total)) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
