import Link from "next/link";
import { ImageIcon, Video } from "lucide-react";
import { rupees } from "@/lib/format";
import type { ProductMasterRow } from "@/features/admin/server/productMasterSheet";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

const statusBadge: Record<string, string> = {
  approved: "bg-success-50 text-success-700",
  pending: "bg-warning-50 text-warning-700",
  rejected: "bg-danger-50 text-danger-700"
};

const channelBadge: Record<ProductMasterRow["channel"], string> = {
  b2c: "bg-ink-100 text-ink-700",
  b2b: "bg-b2b-50 text-b2b-500",
  both: "bg-orange-50 text-orange-700",
  neither: "bg-ink-100 text-ink-400"
};

function ProductCodeCell({ r }: { r: ProductMasterRow }) {
  if (!r.product_code) return <span className="text-ink-400 text-[12px]">—</span>;
  return <span className="font-mono text-[12px] font-bold text-navy-800">{r.product_code}</span>;
}

function ProductCell({ r }: { r: ProductMasterRow }) {
  return (
    <div>
      <div className="font-semibold text-ink-900">{r.name}</div>
      <div className="text-[11px] text-ink-500 capitalize">
        {r.condition}
        {r.brand_name && <> · {r.brand_name}</>}
      </div>
    </div>
  );
}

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
      <div>{r.main_category_name ?? "—"}</div>
      <div className="text-ink-600">
        {r.category_name}
        {r.category_tag && <span className="text-ink-500 font-mono"> · {r.category_tag}</span>}
      </div>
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

function PricingCell({ r }: { r: ProductMasterRow }) {
  return (
    <div className="text-[12.5px] leading-snug">
      <span className={`inline-block text-[10.5px] font-bold px-1.5 py-0.5 rounded-pill mb-1 ${channelBadge[r.channel]}`}>
        {r.channel === "both" ? "B2B + B2C" : r.channel === "neither" ? "unlisted" : r.channel.toUpperCase()}
      </span>
      <div className="font-semibold tabular-nums">{rupees(r.base_price)}</div>
      {r.discount_pct > 0 && <div className="text-success-700 tabular-nums">{r.discount_pct}% off</div>}
      {r.b2b_moq != null && <div className="text-ink-500 tabular-nums">MOQ {r.b2b_moq}</div>}
    </div>
  );
}

function StockCell({ r }: { r: ProductMasterRow }) {
  return (
    <div className="text-[12px] leading-snug tabular-nums">
      <div className="text-ink-500">Open {r.opening_stock}</div>
      <div className="text-danger-700">− Sold {r.sales}</div>
      <div className="text-success-700">+ Added {r.added}</div>
      <div className={`font-bold ${r.closing_stock <= 0 ? "text-danger-700" : "text-ink-900"}`}>Close {r.closing_stock}</div>
    </div>
  );
}

function MediaCell({ r }: { r: ProductMasterRow }) {
  return (
    <div className="text-[12px] text-ink-600 flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1"><ImageIcon size={12} strokeWidth={1.75} /> {r.image_count}</span>
      <span className="inline-flex items-center gap-1"><Video size={12} strokeWidth={1.75} /> {r.video_count}</span>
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
              <ProductCell r={r} />
            </DataCardHeader>
            <DataCardRow label="Product code"><ProductCodeCell r={r} /></DataCardRow>
            <DataCardRow label="Seller"><SellerCell r={r} /></DataCardRow>
            <DataCardRow label="Category"><CategoryCell r={r} /></DataCardRow>
            <DataCardRow label="Codes"><CodesCell r={r} /></DataCardRow>
            <DataCardRow label="Pricing"><PricingCell r={r} /></DataCardRow>
            <DataCardRow label="Stock"><StockCell r={r} /></DataCardRow>
            <DataCardRow label="Media"><MediaCell r={r} /></DataCardRow>
            {r.description && <DataCardRow label="Description"><span className="text-left line-clamp-2">{r.description}</span></DataCardRow>}
            {r.specs_text && <DataCardRow label="Specs"><span className="text-left line-clamp-2">{r.specs_text}</span></DataCardRow>}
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
        <table className="w-full min-w-[1500px] text-sm">
          <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2.5">Code</th>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">Seller</th>
              <th className="text-left px-4 py-2.5">Category / Subcategory</th>
              <th className="text-left px-4 py-2.5">Codes</th>
              <th className="text-left px-4 py-2.5">Pricing</th>
              <th className="text-left px-4 py-2.5">Stock</th>
              <th className="text-left px-4 py-2.5">Media</th>
              <th className="text-left px-4 py-2.5">Specs</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r.id}>
                <td className="px-4 py-3"><ProductCodeCell r={r} /></td>
                <td className="px-4 py-3 max-w-[220px]"><ProductCell r={r} /></td>
                <td className="px-4 py-3"><SellerCell r={r} /></td>
                <td className="px-4 py-3"><CategoryCell r={r} /></td>
                <td className="px-4 py-3"><CodesCell r={r} /></td>
                <td className="px-4 py-3"><PricingCell r={r} /></td>
                <td className="px-4 py-3"><StockCell r={r} /></td>
                <td className="px-4 py-3"><MediaCell r={r} /></td>
                <td className="px-4 py-3 text-[12px] text-ink-600 max-w-[220px] truncate" title={r.specs_text}>
                  {r.specs_text || <span className="text-ink-400">—</span>}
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
