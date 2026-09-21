import Link from "next/link";
import Image from "next/image";
import { listAdminProducts } from "@/features/admin/server";
import { ProductReviewCard } from "@/features/admin/components/ProductReviewCard";
import { AdminProductDeleteButton } from "@/features/admin/components/AdminProductDeleteButton";
import { AdminCatalogToggleButton } from "@/features/admin/components/AdminCatalogToggleButton";
import { rupees } from "@/lib/format";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

export const dynamic = "force-dynamic";

type Tab = "pending" | "approved" | "rejected" | "hidden" | "all" | "no_package";

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "pending", label: "Pending review" },
  { value: "approved", label: "Approved" },
  { value: "hidden", label: "Hidden" },
  { value: "rejected", label: "Rejected" },
  { value: "no_package", label: "No package size" },
  { value: "all", label: "All" }
];

type ListRow = {
  id: string;
  slug: string;
  name: string;
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  sku: string | null;
  hsn_code: string | null;
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
  is_catalog_template: boolean;
  cod_available: boolean;
  rejection_reason: string | null;
  package_missing: boolean;
  seller: { business_name: string } | null;
  category: { name: string } | null;
};

export default async function AdminProductsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status: Tab = TABS.some(t => t.value === sp.status) ? (sp.status as Tab) : "pending";
  const products = await listAdminProducts(status);
  // Who has listings without a package size, most first — the sellers to chase.
  const bySeller =
    status === "no_package"
      ? Object.entries(
          (products as unknown as ListRow[]).reduce<Record<string, number>>((acc, p) => {
            const name = p.seller?.business_name ?? "No seller";
            acc[name] = (acc[name] ?? 0) + 1;
            return acc;
          }, {})
        ).sort((a, b) => b[1] - a[1])
      : [];

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Products</h1>
          <p className="text-sm text-ink-600 mt-1">
            Approve, edit, or hide products. Every change is audit-logged.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600 shrink-0"
        >
          + Add product
        </Link>
      </header>

      <nav className="flex gap-1 border-b border-ink-200 overflow-x-auto">
        {TABS.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/products?status=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px whitespace-nowrap ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {status === "no_package" && products.length > 0 && (
        <div className="bg-warning-50 border border-warning-500 rounded-xl px-4 py-3 text-[13px] text-ink-700">
          <p>
            <b>{products.length}</b> live or pending {products.length === 1 ? "product has" : "products have"} no package
            size. Customers pay the flat delivery fee on them and sellers cannot book Ekart until it is added. Sellers see
            this on their dashboard; you can also add it here with Edit.
          </p>
          <p className="mt-1.5 text-ink-600">
            {bySeller.map(([name, n]) => `${name} (${n})`).join(" · ")}
          </p>
        </div>
      )}

      {products.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          Nothing here.
        </div>
      ) : status === "pending" ? (
        <div className="space-y-4">
          {products.map(p => (
            // @ts-expect-error nested join shape narrowed by ProductReviewCard
            <ProductReviewCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <ProductTable rows={products as unknown as ListRow[]} />
      )}
    </div>
  );
}

function StatusBadge({ p }: { p: ListRow }) {
  return (
    <span
      className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
        p.approval_status === "approved"
          ? "bg-success-50 text-success-700"
          : p.approval_status === "rejected"
          ? "bg-danger-50 text-danger-700"
          : "bg-warning-50 text-warning-700"
      }`}
    >
      {p.approval_status}
    </span>
  );
}

function RowActions({ p }: { p: ListRow }) {
  return (
    <div className="inline-flex items-center gap-2">
      <Link
        href={`/admin/products/${p.id}/edit`}
        className="inline-flex items-center h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
      >
        Edit
      </Link>
      <AdminCatalogToggleButton
        id={p.id}
        isTemplate={p.is_catalog_template}
        approved={p.approval_status === "approved"}
      />
      <AdminProductDeleteButton id={p.id} name={p.name} />
    </div>
  );
}

function ProductTable({ rows }: { rows: ListRow[] }) {
  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(p => (
          <DataCard key={`m-${p.id}`}>
            <DataCardHeader trailing={<StatusBadge p={p} />}>
              <div className="flex items-center gap-3">
                <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                  {p.images?.[0] && (
                    <Image src={p.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{p.name}</div>
                  <div className="text-[12px] text-ink-500 truncate">{p.category?.name ?? "—"}</div>
                  {(p.sku || p.hsn_code) && (
                    <div className="text-[11px] text-ink-400 truncate font-mono">
                      {p.sku && `SKU ${p.sku}`}{p.sku && p.hsn_code && " · "}{p.hsn_code && `HSN ${p.hsn_code}`}
                    </div>
                  )}
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Seller">{p.seller?.business_name ?? "—"}</DataCardRow>
            <DataCardRow label="Price">
              <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.price)}</span>
              {p.mrp > p.price && <span className="text-[11px] text-ink-500 line-through ml-1">{rupees(p.mrp)}</span>}
            </DataCardRow>
            <DataCardRow label="Stock">
              <span className={`font-semibold ${p.stock <= 0 ? "text-danger-700" : "text-ink-700"}`} style={{ fontVariantNumeric: "tabular-nums" }}>{p.stock}</span>
            </DataCardRow>
            <DataCardRow label="Flags">
              <div className="flex flex-wrap gap-1 justify-end">
                <Flag on={p.cod_available} label="COD" />
                <Flag on={p.visible} label="Visible" />
                {p.package_missing && <Flag on={false} label="No box" warn />}
              </div>
            </DataCardRow>
            {p.approval_status === "rejected" && p.rejection_reason && (
              <DataCardRow label="Reason"><span className="text-danger-700">{p.rejection_reason}</span></DataCardRow>
            )}
            <DataCardActions><RowActions p={p} /></DataCardActions>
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
              <th className="text-left font-bold px-4 py-2.5">Seller</th>
              <th className="text-right font-bold px-4 py-2.5">Price</th>
              <th className="text-right font-bold px-4 py-2.5">Stock</th>
              <th className="text-left font-bold px-4 py-2.5">Flags</th>
              <th className="text-left font-bold px-4 py-2.5">Status</th>
              <th className="text-right font-bold px-4 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(p => (
              <tr key={p.id} className="hover:bg-[var(--bg-page)]">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                      {p.images?.[0] && (
                        <Image src={p.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold truncate max-w-[280px]">{p.name}</div>
                      <div className="text-[12px] text-ink-500 truncate max-w-[280px]">
                        {p.category?.name ?? "—"}
                      </div>
                      {(p.sku || p.hsn_code) && (
                        <div className="text-[11px] text-ink-400 truncate max-w-[280px] font-mono">
                          {p.sku && `SKU ${p.sku}`}{p.sku && p.hsn_code && " · "}{p.hsn_code && `HSN ${p.hsn_code}`}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-ink-700">{p.seller?.business_name ?? "—"}</td>
                <td className="px-4 py-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  <div className="font-semibold">{rupees(p.price)}</div>
                  {p.mrp > p.price && (
                    <div className="text-[11px] text-ink-500 line-through">{rupees(p.mrp)}</div>
                  )}
                </td>
                <td
                  className="px-4 py-3 text-right font-semibold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  <span className={p.stock <= 0 ? "text-danger-700" : "text-ink-700"}>{p.stock}</span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <Flag on={p.cod_available} label="COD" />
                    <Flag on={p.visible} label="Visible" />
                {p.package_missing && <Flag on={false} label="No box" warn />}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge p={p} />
                  {p.approval_status === "rejected" && p.rejection_reason && (
                    <p className="text-[11px] text-danger-700 mt-1 max-w-[200px]">
                      {p.rejection_reason}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-right"><RowActions p={p} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
    </>
  );
}

function Flag({ on, label, warn = false }: { on: boolean; label: string; warn?: boolean }) {
  return (
    <span
      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
        warn ? "bg-warning-50 text-warning-700" : on ? "bg-success-50 text-success-700" : "bg-ink-100 text-ink-500"
      }`}
    >
      {label}
    </span>
  );
}
