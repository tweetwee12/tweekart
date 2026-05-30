import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "next/image";
import { requireAgent } from "@/features/agent/auth";
import { listReferredSellerProducts } from "@/features/agent/server";
import { supabaseServer } from "@/lib/supabase/server";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

export const dynamic = "force-dynamic";

function inr(n: number) {
  return `₹${(n ?? 0).toLocaleString("en-IN")}`;
}

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-warning-50 text-warning-700 border-warning-100",
  approved: "bg-success-50 text-success-700 border-success-100",
  rejected: "bg-danger-50 text-danger-700 border-danger-100"
};

export default async function AgentSellerProductsPage({
  params
}: {
  params: Promise<{ sellerId: string }>;
}) {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const { sellerId } = await params;

  const products = await listReferredSellerProducts(auth.agent.user_id, sellerId);
  if (products === null) notFound();          // not the agent's referral

  const sb = await supabaseServer();
  const { data: seller } = await sb
    .from("sellers")
    .select("business_name")
    .eq("user_id", sellerId)
    .maybeSingle();
  const businessName = (seller as { business_name: string } | null)?.business_name ?? "(unknown)";

  return (
    <div className="space-y-6">
      <header>
        <Link href="/agent/sellers" className="text-[13px] text-ink-500 hover:text-ink-700">
          ← All referred sellers
        </Link>
        <h1 className="font-display font-extrabold text-3xl tracking-tight mt-1">{businessName}</h1>
        <p className="text-sm text-ink-600 mt-1">
          {products.length} listing{products.length === 1 ? "" : "s"} — edits go live immediately.
        </p>
      </header>

      {/* Mobile: stacked cards */}
      <DataCardList>
        {products.length === 0 && (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">This seller hasn&apos;t added any products yet.</div>
        )}
        {products.map(p => (
          <DataCard key={`m-${p.id}`}>
            <DataCardHeader trailing={
              <span className={`inline-flex items-center text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-pill border ${
                STATUS_BADGE[p.approval_status] ?? "bg-ink-50 text-ink-700 border-ink-200"
              }`}>
                {p.approval_status}
              </span>
            }>
              <div className="flex items-center gap-3">
                {p.images[0] ? (
                  <Image src={p.images[0]} alt={p.name} width={40} height={40} className="w-10 h-10 rounded border border-ink-200 object-contain bg-white" />
                ) : (
                  <div className="w-10 h-10 rounded border border-ink-200 bg-ink-50" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-ink-800 text-[13px] truncate">{p.name}</div>
                  <div className="text-[12px] text-ink-500 font-mono truncate">{p.slug}</div>
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Channel">
              <span className="font-semibold uppercase tracking-wider text-[11px]">{p.channel}</span>
              {p.channel === "b2b" && p.b2b_moq ? <span className="text-ink-500 text-[12px] ml-1">MOQ {p.b2b_moq}</span> : null}
            </DataCardRow>
            <DataCardRow label="Price"><span className="font-semibold">{inr(p.price)}</span></DataCardRow>
            <DataCardRow label="Stock">{p.stock}</DataCardRow>
            <DataCardActions>
              <Link href={`/agent/sellers/${sellerId}/products/${p.id}/edit`} className="text-[13px] font-bold text-orange-600 hover:text-orange-700">
                Edit →
              </Link>
            </DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      <section className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">Channel</th>
              <th className="text-right px-4 py-2.5">Price</th>
              <th className="text-right px-4 py-2.5">Stock</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {products.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center py-6 text-sm text-ink-500">
                  This seller hasn&apos;t added any products yet.
                </td>
              </tr>
            )}
            {products.map(p => (
              <tr key={p.id}>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    {p.images[0] ? (
                      <Image
                        src={p.images[0]}
                        alt={p.name}
                        width={40}
                        height={40}
                        className="w-10 h-10 rounded border border-ink-200 object-contain bg-white"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded border border-ink-200 bg-ink-50" />
                    )}
                    <div>
                      <div className="font-semibold text-ink-800 text-[13px]">{p.name}</div>
                      <div className="text-[12px] text-ink-500 font-mono">{p.slug}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-2.5 text-[13px]">
                  <span className="font-semibold uppercase tracking-wider text-[11px]">
                    {p.channel}
                  </span>
                  {p.channel === "b2b" && p.b2b_moq ? (
                    <span className="text-ink-500 text-[12px] ml-1">MOQ {p.b2b_moq}</span>
                  ) : null}
                </td>
                <td className="px-4 py-2.5 text-[13px] text-right font-semibold">{inr(p.price)}</td>
                <td className="px-4 py-2.5 text-[13px] text-right">{p.stock}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`inline-flex items-center text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-pill border ${
                      STATUS_BADGE[p.approval_status] ?? "bg-ink-50 text-ink-700 border-ink-200"
                    }`}
                  >
                    {p.approval_status}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Link
                    href={`/agent/sellers/${sellerId}/products/${p.id}/edit`}
                    className="text-[13px] font-bold text-orange-600 hover:text-orange-700"
                  >
                    Edit →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
