import Link from "next/link";
import { requireAdmin } from "@/features/admin/auth";
import { getProductTaxCheck, type RateSource } from "@/features/admin/server/gstProducts";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, Chip, GstTabs } from "@/features/admin/components/gst/GstUi";
import { SetHsnInline } from "@/features/admin/components/gst/SetHsnInline";

export const dynamic = "force-dynamic";

type Tab = "missing" | "invalid" | "unrated" | "rated";

const SOURCE_LABEL: Record<RateSource, string> = {
  code: "Set on the code",
  parent: "Inherited from a parent heading",
  chapter: "Chapter's typical rate",
  slab: "Price slab",
  none: "No rate — 18% fallback"
};

/**
 * Product tax check: listings with no HSN, with an HSN that is not a real
 * code, and on real codes nobody has given a rate. Products take their rate
 * from the HSN master, so these three queues are where a wrong rate comes from.
 */
export default async function ProductTaxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;
  const [{ tab: tabRaw }, check] = await Promise.all([searchParams, getProductTaxCheck()]);
  const tab: Tab = (["missing", "invalid", "unrated", "rated"] as const).find(t => t === tabRaw) ?? "missing";
  const c = check.counts;
  const liveTotal = c.bySource.code + c.bySource.parent + c.bySource.chapter + c.bySource.slab + c.bySource.none;

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "missing", label: "No HSN", count: c.missingHsn },
    { key: "invalid", label: "HSN not in master", count: c.notInMaster },
    { key: "unrated", label: "No confirmed rate", count: check.unrated.length },
    { key: "rated", label: "Rated", count: check.rated.length }
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="Product tax check"
        description="A product's GST rate always comes from its HSN code. These lists are where a wrong or missing rate starts."
      />
      <GstTabs current="/admin/gst/products" />

      <Card title={`How the ${liveTotal} live products with a valid HSN get their GST rate`}>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {(Object.keys(SOURCE_LABEL) as RateSource[]).map(s => (
            <div key={s} className="rounded-lg bg-ink-50 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{SOURCE_LABEL[s]}</div>
              <div className="font-display font-extrabold text-xl text-navy-800 tabular-nums">{c.bySource[s]}</div>
            </div>
          ))}
        </div>
        <p className="text-[12px] text-ink-500 mt-3">
          A product has no rate of its own to disagree with the master: the rate is read from its HSN code when an order
          line is stamped. &ldquo;Chapter&apos;s typical rate&rdquo; is the reference badge for the whole chapter, not a
          rate set for that code. Rates are set in the{" "}
          <Link href="/admin/hsn" className="text-orange-600 font-semibold hover:underline">HSN manager</Link>; per your
          decision, they load only once your CA has confirmed <span className="font-mono">docs/gst/hsn-rates-proposed.csv</span>.
          Plus {c.missingHsnLive} live product{c.missingHsnLive === 1 ? "" : "s"} with no HSN.
        </p>
      </Card>

      <nav className="flex flex-wrap gap-1.5" aria-label="Lists">
        {tabs.map(t => (
          <Link
            key={t.key}
            href={`/admin/gst/products?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`h-8 px-3 inline-flex items-center rounded-pill text-[12px] font-bold border ${
              tab === t.key ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
            }`}
          >
            {t.label} <span className="ml-1 tabular-nums opacity-70">{t.count}</span>
          </Link>
        ))}
      </nav>

      {tab === "missing" && (
        <Card
          title="Listings with no HSN code"
          description="Their invoices print no HSN and the GST falls back to 18%. Setting the code here changes only the code, so a live listing stays live."
        >
          {check.missing.length === 0 ? (
            <p className="text-[13px] text-success-700 font-semibold">Every listing has an HSN code.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3">HSN</th>
                  </tr>
                </thead>
                <tbody>
                  {check.missing.map(p => (
                    <tr key={p.id} className="border-b border-ink-100 align-top">
                      <td className="py-2 pr-3">
                        <div className="font-semibold">{p.name}</div>
                        {p.live ? <Chip tone="success">Live</Chip> : <Chip tone="neutral">{p.approval_status}</Chip>}
                      </td>
                      <td className="py-2 pr-3">{p.category ?? "—"}</td>
                      <td className="py-2 pr-3">{p.seller ?? "—"}</td>
                      <td className="py-2 pr-3"><SetHsnInline productId={p.id} hint={p.hint_code} hintCount={p.hint_count} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "invalid" && (
        <Card
          title="Listings whose HSN code is not a real code"
          description={
            <>
              Correct these in the HSN manager&apos;s <strong>Fix these listings</strong> tool, which suggests the nearest
              real subheading where one can be told mechanically.
            </>
          }
          actions={
            <Link href="/admin/hsn" className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100">
              Open HSN manager
            </Link>
          }
        >
          {check.notInMaster.length === 0 ? (
            <p className="text-[13px] text-success-700 font-semibold">Every HSN code in use is in the master.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Code typed</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Seller</th>
                </tr>
              </thead>
              <tbody>
                {check.notInMaster.map(p => (
                  <tr key={p.id} className="border-b border-ink-100">
                    <td className="py-2 pr-3">
                      <span className="font-semibold">{p.name}</span> {p.live && <Chip tone="success">Live</Chip>}
                    </td>
                    <td className="py-2 pr-3 font-mono text-danger-700">{p.hsn_code}</td>
                    <td className="py-2 pr-3">{p.category ?? "—"}</td>
                    <td className="py-2 pr-3">{p.seller ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {(tab === "unrated" || tab === "rated") && (
        <Card
          title={tab === "unrated" ? "HSN codes in use with no confirmed rate" : "HSN codes in use with a rate"}
          description={
            tab === "unrated"
              ? "Charged at the chapter's typical rate where there is one, else 18%. Most-used first."
              : "Rates set on the code, a parent heading, or a price slab."
          }
        >
          {(tab === "unrated" ? check.unrated : check.rated).length === 0 ? (
            <p className="text-[13px] text-ink-600">None.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3">HSN</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3">Rate now</th>
                    <th className="py-2 pr-3 text-right">Live</th>
                    <th className="py-2 pr-3 text-right">All</th>
                    <th className="py-2 pr-3">For example</th>
                  </tr>
                </thead>
                <tbody>
                  {(tab === "unrated" ? check.unrated : check.rated).map(u => (
                    <tr key={u.code} className="border-b border-ink-100 align-top">
                      <td className="py-2 pr-3 font-mono">{u.code}</td>
                      <td className="py-2 pr-3 text-[12px] text-ink-700 max-w-[280px]">{u.description ?? "—"}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {u.rate_pct !== null ? `${u.rate_pct}%` : u.source === "slab" ? "By price" : "18% (fallback)"}
                        <div className="text-[11px] text-ink-500">{SOURCE_LABEL[u.source]}</div>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{u.live}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{u.products}</td>
                      <td className="py-2 pr-3 text-[12px] text-ink-600">{u.examples.join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
