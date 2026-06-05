import Link from "next/link";
import Image from "next/image";
import { listAdminCatalogProducts } from "@/features/admin/catalog";
import { CatalogActiveButton } from "./CatalogActiveButton";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: "all" | "active" | "inactive" | "pending"; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Live in catalog" },
  { value: "inactive", label: "Retired" },
  { value: "pending", label: "Pending" }
];

type Row = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  hsn_code: string | null;
  images: string[];
  approval_status: string;
  active: boolean;
  created_at: string;
  brand: { name: string } | null;
  category: { name: string } | null;
};

export default async function AdminCatalogPage({
  searchParams
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const sp = await searchParams;
  const filter = (sp.filter as "all" | "active" | "inactive" | "pending") ?? "all";
  const rows = (await listAdminCatalogProducts(filter)) as Row[];

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Catalog</h1>
          <p className="text-sm text-ink-600 mt-1">
            Admin-owned products sellers attach offers to. A catalog product appears on the
            storefront only once a seller adds an in-stock offer.
          </p>
        </div>
        <Link
          href="/admin/catalog/new"
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600 shrink-0"
        >
          + New catalog product
        </Link>
      </header>

      <nav className="flex gap-1 border-b border-ink-200">
        {TABS.map(t => {
          const active = filter === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/catalog?filter=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          Nothing here.
        </div>
      ) : (
        <CatalogTable rows={rows} />
      )}
    </div>
  );
}

function StatusBadge({ r }: { r: Row }) {
  const { label, cls } = statusOf(r);
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${cls}`}>{label}</span>;
}

function statusOf(r: Row): { label: string; cls: string } {
  if (!r.active) return { label: "Retired", cls: "bg-ink-100 text-ink-600" };
  if (r.approval_status === "pending") return { label: "Pending", cls: "bg-warning-50 text-warning-700" };
  if (r.approval_status === "approved") return { label: "Live in catalog", cls: "bg-success-50 text-success-700" };
  return { label: r.approval_status, cls: "bg-ink-100 text-ink-600" };
}

function RowActions({ r }: { r: Row }) {
  return (
    <div className="inline-flex items-center gap-2">
      <Link
        href={`/admin/catalog/${r.id}/edit`}
        className="inline-flex items-center h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
      >
        Edit
      </Link>
      <CatalogActiveButton id={r.id} active={r.active} />
    </div>
  );
}

function ConditionChip({ condition }: { condition: "new" | "refurbished" }) {
  return (
    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-ink-100 text-ink-600 uppercase tracking-wider">
      {condition === "new" ? "NEW" : "REFURB"}
    </span>
  );
}

function CatalogTable({ rows }: { rows: Row[] }) {
  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={`m-${r.id}`}>
            <DataCardHeader trailing={<StatusBadge r={r} />}>
              <div className="flex items-center gap-3">
                <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                  {r.images?.[0] && (
                    <Image src={r.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{r.name}</div>
                  <div className="text-[12px] text-ink-500 truncate">
                    {[r.brand?.name, r.category?.name].filter(Boolean).join(" · ") || "—"}
                  </div>
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Condition"><ConditionChip condition={r.condition} /></DataCardRow>
            <DataCardRow label="HSN">
              <span className="font-mono text-[12px] text-ink-600">{r.hsn_code ?? "—"}</span>
            </DataCardRow>
            <DataCardActions><RowActions r={r} /></DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-[var(--bg-page)] text-[11px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left font-bold px-4 py-2.5">Product</th>
                <th className="text-left font-bold px-4 py-2.5">Brand / category</th>
                <th className="text-left font-bold px-4 py-2.5">Condition</th>
                <th className="text-left font-bold px-4 py-2.5">HSN</th>
                <th className="text-left font-bold px-4 py-2.5">Status</th>
                <th className="text-right font-bold px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map(r => (
                <tr key={r.id} className="hover:bg-[var(--bg-page)]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                        {r.images?.[0] && (
                          <Image src={r.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />
                        )}
                      </div>
                      <div className="font-semibold truncate max-w-[280px]">{r.name}</div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-700">
                    {[r.brand?.name, r.category?.name].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="px-4 py-3"><ConditionChip condition={r.condition} /></td>
                  <td className="px-4 py-3 font-mono text-[12px] text-ink-600">{r.hsn_code ?? "—"}</td>
                  <td className="px-4 py-3"><StatusBadge r={r} /></td>
                  <td className="px-4 py-3 text-right"><RowActions r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
