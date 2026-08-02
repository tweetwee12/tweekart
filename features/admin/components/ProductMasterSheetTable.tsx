import Link from "next/link";
import { rupees } from "@/lib/format";
import type { ProductMasterRow } from "@/features/admin/server/productMasterSheet";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

const statusBadge: Record<string, string> = {
  approved: "bg-success-50 text-success-700",
  pending: "bg-warning-50 text-warning-700",
  rejected: "bg-danger-50 text-danger-700"
};

function SellerCell({ r }: { r: ProductMasterRow }) {
  if (!r.seller_business_name) return <span className="text-ink-400">—</span>;
  return (
    <div className="text-[12.5px] leading-snug">
      <div className="font-semibold">{r.seller_business_name}</div>
      {r.seller_code && <div className="text-ink-500 font-mono">{r.seller_code}</div>}
    </div>
  );
}

function CategoryCell({ r }: { r: ProductMasterRow }) {
  if (!r.category_name) return <span className="text-ink-400">—</span>;
  return (
    <div className="text-[12.5px] leading-snug">
      <div>{r.category_name}</div>
      {r.category_tag && <div className="text-ink-500 font-mono">{r.category_tag}</div>}
    </div>
  );
}

function CodesCell({ r }: { r: ProductMasterRow }) {
  if (!r.sku && !r.hsn_code) return <span className="text-ink-400">—</span>;
  return (
    <div className="text-[12px] font-mono leading-snug">
      {r.sku && <div>SKU {r.sku}</div>}
      {r.hsn_code && <div className="text-ink-500">HSN {r.hsn_code}</div>}
    </div>
  );
}

export function ProductMasterSheetTable({ rows }: { rows: ProductMasterRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No products match these filters.
      </div>
    );
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={r.id}>
            <DataCardHeader
              trailing={
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.approval_status] ?? "bg-ink-100 text-ink-600"}`}>
                  {r.approval_status}
                </span>
              }
            >
              <div className="font-semibold">{r.name}</div>
              <div className="text-[11px] text-ink-500 capitalize">{r.condition}</div>
            </DataCardHeader>
            <DataCardRow label="Seller"><SellerCell r={r} /></DataCardRow>
            <DataCardRow label="Category"><CategoryCell r={r} /></DataCardRow>
            <DataCardRow label="Codes"><CodesCell r={r} /></DataCardRow>
            <DataCardRow label="Price">
              <span className="font-semibold tabular-nums">{rupees(r.price)}</span>
              {r.mrp > r.price && <span className="text-[11px] text-ink-500 line-through ml-1">{rupees(r.mrp)}</span>}
            </DataCardRow>
            <DataCardRow label="Stock">
              <span className={`font-semibold tabular-nums ${r.stock <= 0 ? "text-danger-700" : ""}`}>{r.stock}</span>
            </DataCardRow>
            <DataCardActions>
              <Link
                href={`/admin/products/${r.id}/edit`}
                className="inline-flex items-center h-8 px-3 rounded border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
              >
                Edit
              </Link>
            </DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">Seller</th>
              <th className="text-left px-4 py-2.5">Category</th>
              <th className="text-left px-4 py-2.5">Codes</th>
              <th className="text-right px-4 py-2.5">Price</th>
              <th className="text-right px-4 py-2.5">Stock</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-ink-900">{r.name}</div>
                  <div className="text-[11px] text-ink-500 capitalize">{r.condition}</div>
                </td>
                <td className="px-4 py-3"><SellerCell r={r} /></td>
                <td className="px-4 py-3"><CategoryCell r={r} /></td>
                <td className="px-4 py-3"><CodesCell r={r} /></td>
                <td className="px-4 py-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  <span className="font-semibold">{rupees(r.price)}</span>
                  {r.mrp > r.price && <div className="text-[11px] text-ink-500 line-through">{rupees(r.mrp)}</div>}
                </td>
                <td className={`px-4 py-3 text-right font-semibold ${r.stock <= 0 ? "text-danger-700" : ""}`} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {r.stock}
                </td>
                <td className="px-4 py-3">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.approval_status] ?? "bg-ink-100 text-ink-600"}`}>
                    {r.approval_status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/admin/products/${r.id}/edit`}
                    className="inline-flex items-center h-8 px-3 rounded border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 whitespace-nowrap"
                  >
                    Edit
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
