import Link from "next/link";
import { Building2, Truck } from "lucide-react";
import { listSellerPickupLocations } from "@/features/shipping/pickup-admin";
import { isEkartConfigured } from "@/lib/ekart";
import { PageHeader } from "@/components/panel/PageHeader";
import { PickupEkartSync } from "@/features/admin/components/PickupEkartSync";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "business", label: "Business", Icon: Building2 },
  { key: "ekart", label: "Pickup on Ekart", Icon: Truck }
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default async function AdminPickupPage({
  searchParams
}: {
  // The tab lives in the URL so it survives a refresh and the push button's
  // router.refresh(), and so a link can point straight at the Ekart view.
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const active: TabKey = tab === "ekart" ? "ekart" : "business";
  const rows = await listSellerPickupLocations();
  const configured = isEkartConfigured();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Shipping"
        title="Pickup addresses"
        description="Where couriers collect each seller's parcels, and whether Ekart has been told about it yet."
      />

      <nav aria-label="View" className="flex gap-1 border-b border-ink-200">
        {TABS.map(({ key, label, Icon }) => (
          <Link
            key={key}
            href={`/admin/shipping/pickup?tab=${key}`}
            scroll={false}
            aria-current={key === active ? "page" : undefined}
            className={`inline-flex items-center gap-2 px-4 h-10 text-sm font-bold border-b-2 -mb-px ${
              key === active
                ? "border-orange-500 text-navy-800"
                : "border-transparent text-ink-500 hover:text-ink-700"
            }`}
          >
            <Icon size={15} strokeWidth={1.75} />
            {label}
          </Link>
        ))}
      </nav>

      {!configured && (
        <div className="bg-warning-50 rounded-xl px-4 py-3 text-sm text-warning-700 font-semibold">
          Ekart is not configured on this environment, so nothing can be registered from here. Addresses below are
          still shown.
        </div>
      )}

      {active === "business" ? <BusinessTab rows={rows} /> : <PickupEkartSync rows={rows} />}
    </div>
  );
}

/**
 * What the seller registered as their business, next to where they actually
 * ship from. The two are separate on purpose — the application address is what
 * was claimed at apply time and never moves, the pickup address is live and an
 * admin can change it — and seeing them side by side is how you catch a seller
 * whose parcels would leave from an address their GSTIN does not cover.
 */
function BusinessTab({ rows }: { rows: Awaited<ReturnType<typeof listSellerPickupLocations>> }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-page)] text-left">
            <tr className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
              <th className="px-4 py-2.5">Seller</th>
              <th className="px-4 py-2.5">GSTIN</th>
              <th className="px-4 py-2.5">Phone</th>
              <th className="px-4 py-2.5">Business address</th>
              <th className="px-4 py-2.5">Pickup address</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-500">
                  No sellers yet.
                </td>
              </tr>
            )}
            {rows.map(r => {
              const pickup = [r.pickup_line1, r.pickup_city, [r.pickup_state, r.pickup_pincode].filter(Boolean).join(" ")]
                .filter(Boolean)
                .join(", ");
              const sameAsBusiness = Boolean(pickup) && pickup === r.business_address;
              return (
                <tr key={r.seller_id}>
                  <td className="px-4 py-3 align-top">
                    <Link
                      href={`/admin/sellers/master-sheet/${r.seller_id}`}
                      className="font-semibold hover:text-orange-600"
                    >
                      {r.business_name}
                    </Link>
                    <div className="text-[12px] text-ink-500 font-mono">{r.seller_code ?? "—"}</div>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[13px]">
                    {r.gst_number ?? <span className="text-ink-400">—</span>}
                  </td>
                  <td className="px-4 py-3 align-top tabular-nums">
                    {r.phone ?? <span className="text-ink-400">—</span>}
                  </td>
                  <td className="px-4 py-3 align-top max-w-xs text-ink-700">
                    {r.business_address ?? <span className="text-ink-400">—</span>}
                  </td>
                  <td className="px-4 py-3 align-top max-w-xs text-ink-700">
                    {pickup ? (
                      <>
                        {pickup}
                        {sameAsBusiness && (
                          <span className="block text-[11px] text-ink-500 mt-0.5">Same as business address</span>
                        )}
                      </>
                    ) : (
                      <span className="text-warning-700 font-semibold">No pickup address</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
