import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BellRing, FlaskConical, IndianRupee, MousePointerClick, Percent, Send, ShoppingBag, Trophy } from "lucide-react";
import {
  abVerdict,
  FAILURE_LABEL,
  getCampaignStats,
  minutesLabel,
  parseWindow,
  pct,
  WINDOWS,
  windowLabel,
  type CampaignStats
} from "@/features/notifications/push-analytics";
import { Card, Empty, FunnelBars, Kpi, Segmented } from "@/features/admin/components/PushAnalyticsUi";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

const dateTime = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function PushCampaignReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ window?: string }> }) {
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);
  const win = parseWindow((await searchParams).window);
  const c = await getCampaignStats(id, win);
  if (!c) notFound();

  const t = c.totals;
  const a = c.attribution;
  const pushed = t.tracked - t.no_device;
  const peak = Math.max(1, ...c.opens_by_hour.map(h => h.opened));
  const hours = Array.from({ length: 48 }, (_, h) => c.opens_by_hour.find(x => x.hour === h)?.opened ?? 0);

  return (
    <div className="space-y-6">
      <Link href={`/admin/push/analytics?window=${win}`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-600 hover:text-ink-900">
        <ArrowLeft size={14} strokeWidth={2} /> Push analytics
      </Link>

      <header className="grid md:grid-cols-[1fr_300px] gap-5 items-start">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
            {c.plan?.status === "scheduled" ? "Scheduled for" : "Campaign ·"} {dateTime.format(new Date(c.message.sent_at))}
          </div>
          {c.plan && <PlanLine plan={c.plan} />}
          <h1 className="font-display font-extrabold text-3xl tracking-tight mt-1 break-words">{c.message.title}</h1>
          <p className="text-sm text-ink-700 mt-2">{c.message.body}</p>
          <p className="text-[13px] text-ink-600 mt-2">
            Opens <code className="font-mono text-[12px] bg-ink-100 px-1.5 py-0.5 rounded">{c.message.route ?? "/"}</code> · ID <span className="font-mono text-[12px]">{c.id.slice(0, 8)}</span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-ink-600 font-semibold">Attribution window</span>
            <Segmented
              label="Attribution window"
              options={WINDOWS.map(w => ({ value: w, text: w === 24 ? "24 h" : `${w / 24} d` }))}
              current={win}
              href={w => `/admin/push/analytics/campaigns/${encodeURIComponent(c.id)}?window=${w}`}
            />
          </div>
        </div>
        <div className="bg-ink-900 rounded-xl p-3">
          <div className="bg-white rounded-lg p-3 shadow">
            <div className="flex items-center gap-1.5 text-[11px] text-ink-500">
              <span className="w-4 h-4 rounded-full bg-orange-500 inline-block" /> Tweekart
            </div>
            <div className="font-bold text-sm text-ink-900 mt-1">{c.message.title}</div>
            <div className="text-[13px] text-ink-700 leading-snug">{c.message.body}</div>
            {c.message.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.message.image_url} alt="" className="mt-2 rounded-md w-full aspect-[2/1] object-cover" />
            )}
          </div>
        </div>
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        <Kpi icon={Send} label="Audience" value={t.sent.toLocaleString("en-IN")} sub={`${t.no_device} without the app`} />
        <Kpi icon={BellRing} label="Reached a phone" value={t.tracked ? t.delivered.toLocaleString("en-IN") : "—"} sub={`${pct(t.delivered, pushed)} of ${pushed} pushed`} />
        <Kpi icon={MousePointerClick} label="Opened" value={t.opened.toLocaleString("en-IN")} sub={`${pct(t.opened, t.tracked)} · median ${minutesLabel(t.median_open_minutes)}`} />
        <Kpi icon={ShoppingBag} label="Orders" value={String(a.direct_orders + a.assisted_orders)} sub={`${a.direct_orders} direct · ${a.assisted_orders} assisted`} />
        <Kpi icon={IndianRupee} label="Revenue (net)" value={rupees(a.direct_net + a.assisted_net)} sub={`${rupees(a.direct_net)} direct · ${rupees(a.direct_gross)} gross`} />
        <Kpi icon={Percent} label="Conversion" value={pct(a.direct_orders, t.opened)} sub="direct orders ÷ opens" />
      </section>

      {c.variants.length > 1 && <AbResults c={c} />}

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Conversion funnel" sub={`Orders within ${windowLabel(win)} of the tap. ${a.lost ? `${a.lost} attributed order${a.lost === 1 ? " was" : "s were"} cancelled or refunded.` : ""}`}>
          <FunnelBars
            steps={[
              { label: "Audience", value: t.sent },
              { label: "Reached a phone", value: t.delivered },
              { label: "Opened", value: t.opened, note: `${t.opened_push} from the push · ${t.opened_centre} in the notification centre` },
              { label: "Viewed a product", value: c.funnel.product_view },
              { label: "Added to cart", value: c.funnel.add_to_cart },
              { label: "Started checkout", value: c.funnel.checkout_started },
              { label: "Ordered (direct)", value: a.direct_orders }
            ]}
          />
        </Card>
        <Card title="Opens in the first 48 hours" sub="Taps per hour after sending — how fast the campaign landed.">
          {t.opened === 0 ? (
            <Empty>No opens yet.</Empty>
          ) : (
            <>
              <div className="flex items-end gap-px h-40">
                {hours.map((v, h) => (
                  <div key={h} className="flex-1 bg-ink-100 rounded-t relative h-full" title={`Hour ${h + 1}: ${v} opened`}>
                    <div className="absolute bottom-0 inset-x-0 rounded-t bg-orange-500" style={{ height: `${(v / peak) * 100}%` }} />
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[11px] text-ink-500 mt-2">
                <span>Sent</span>
                <span>+24 h</span>
                <span>+48 h</span>
              </div>
            </>
          )}
        </Card>
      </div>

      <Card title="Delivery failures">
        {c.failures.length === 0 ? (
          <Empty>No devices refused this campaign.</Empty>
        ) : (
          <ul className="space-y-2 text-sm">
            {c.failures.map(f => (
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
    </div>
  );
}

const STATUS_TEXT: Record<NonNullable<CampaignStats["plan"]>["status"], string> = {
  scheduled: "Scheduled — not sent yet",
  sending: "Sending now",
  testing: "A/B test running",
  sent: "Sent",
  cancelled: "Cancelled",
  failed: "Failed"
};

function PlanLine({ plan }: { plan: NonNullable<CampaignStats["plan"]> }) {
  const bits = [STATUS_TEXT[plan.status]];
  if (plan.audience === "test") bits.push("test send to the admin");
  if (plan.ab_mode === "split") bits.push("A/B split 50/50");
  if (plan.ab_mode === "winner") {
    bits.push(`A/B test on ${plan.test_percent}%`);
    if (plan.winner_variant) bits.push(`variant ${plan.winner_variant} won and went to everyone else`);
    else if (plan.winner_send_at && plan.status === "testing") bits.push(`winner goes out ${dateTime.format(new Date(plan.winner_send_at))}`);
  }
  return (
    <div className="text-[13px] text-ink-700 mt-1">
      {bits.join(" · ")}
      {plan.last_error && plan.status !== "sent" && <div className="text-[12px] text-danger-700">Last error: {plan.last_error}</div>}
    </div>
  );
}

function AbResults({ c }: { c: CampaignStats }) {
  const a = c.variants.find(v => v.variant === "A");
  const b = c.variants.find(v => v.variant === "B");
  if (!a || !b) return null;
  const v = abVerdict(a, b);
  const winner = c.plan?.winner_variant ?? null;
  let verdict: string;
  if (!v.leader) verdict = "No difference in open rate yet.";
  else if (!v.enough) verdict = `${v.leader} is ahead, but each variant needs at least 30 phones reached before the result means much.`;
  else if ((v.confidence ?? 0) >= 0.95) verdict = `${v.leader} wins: ${Math.round((v.lift ?? 0) * 100)}% higher open rate, ${Math.round((v.confidence ?? 0) * 100)}% confidence.`;
  else verdict = `${v.leader} is ahead by ${Math.round((v.lift ?? 0) * 100)}%, but only ${Math.round((v.confidence ?? 0) * 100)}% confidence — it could still be chance.`;

  return (
    <Card
      title="A/B test"
      sub={c.plan?.ab_mode === "winner" ? "The test group's open rates picked the winner that went to everyone else." : "Everyone got A or B, half and half."}
      action={<FlaskConical size={16} strokeWidth={1.75} className="text-ink-500" />}
    >
      <div className="grid md:grid-cols-2 gap-3">
        {[a, b].map(x => {
          const top = winner ? winner === x.variant : v.leader === x.variant;
          return (
            <div key={x.variant} className={`rounded-lg border p-4 ${top ? "border-orange-400 bg-orange-50/40" : "border-ink-200"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Variant {x.variant}</span>
                {winner === x.variant && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-success-700">
                    <Trophy size={12} strokeWidth={2} /> Winner
                  </span>
                )}
              </div>
              <div className="font-bold text-sm mt-1">{x.title}</div>
              <div className="text-[13px] text-ink-600 line-clamp-2">{x.body}</div>
              <div className="font-display font-extrabold text-3xl text-navy-800 mt-3 tabular-nums">{pct(x.opened, x.delivered)}</div>
              <div className="text-[12px] text-ink-500">open rate · {x.opened} of {x.delivered} reached</div>
              <dl className="grid grid-cols-3 gap-2 mt-3 text-[12px]">
                <div>
                  <dt className="text-ink-500">Sent</dt>
                  <dd className="font-bold tabular-nums">{x.sent}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Orders</dt>
                  <dd className="font-bold tabular-nums">{x.direct_orders}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Revenue</dt>
                  <dd className="font-bold tabular-nums">{rupees(x.net)}</dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
      <p className="text-[13px] font-semibold text-ink-700 mt-3">{verdict}</p>
      <p className="text-[11px] text-ink-500 mt-1">Judged on open rate. Check orders and revenue too before reusing the winning message.</p>
    </Card>
  );
}
