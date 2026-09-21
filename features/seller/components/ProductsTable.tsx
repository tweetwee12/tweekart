import Link from "next/link";
import { rupees } from "@/lib/format";
import { LOW_STOCK_THRESHOLD, type SellerProduct } from "../types";
import { ApprovalBadge } from "./StatusBadge";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";
import { ProductImage } from "@/features/products/components/ProductImage";

const meta = (p: SellerProduct) => `${p.category} · ${p.condition === "refurbished" ? "Refurbished" : "New"}`;
const editLabel = (p: SellerProduct) => (p.approval_status === "rejected" ? "Edit & resubmit" : "Edit");

// Variations (migration 051) are offered on everything except a rejected
// listing — there the seller should fix the original before building a
// group on top of it. A pending listing can still gain variations; each is
// reviewed on its own anyway.
const canAddVariation = (p: SellerProduct) => p.approval_status !== "rejected";

/** Marks a listing that already belongs to a variation group. */
function VariantChip({ p }: { p: SellerProduct }) {
  if (!p.variant_group_id) return null;
  return (
    <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-ink-600 bg-ink-100 rounded-pill px-2 py-0.5">
      {p.variant_label ? `Variation · ${p.variant_label}` : "In a variation group"}
    </span>
  );
}

function AddVariationLink({ p }: { p: SellerProduct }) {
  if (!canAddVariation(p)) return null;
  return (
    <Link
      href={`/seller/products/new?from=${p.id}`}
      className="text-ink-600 font-semibold hover:text-orange-600"
    >
      Add variation
    </Link>
  );
}

function Codes({ p }: { p: SellerProduct }) {
  if (!p.sku && !p.hsn_code) return null;
  return (
    <div className="text-[11px] text-ink-400 mt-0.5 font-mono">
      {p.sku && <span>SKU {p.sku}</span>}
      {p.sku && p.hsn_code && <span> · </span>}
      {p.hsn_code && <span>HSN {p.hsn_code}</span>}
    </div>
  );
}

export function ProductsTable({ products }: { products: SellerProduct[] }) {
  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {products.map(p => (
          <DataCard key={`m-${p.id}`}>
            <DataCardHeader trailing={<ApprovalBadge status={p.approval_status} />}>
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 shrink-0 rounded-md overflow-hidden border border-ink-200">
                  <ProductImage src={p.images[0]} alt={p.name} width={48} height={48} className="object-cover w-full h-full" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-[12px] text-ink-500 mt-0.5">{meta(p)}</div>
                  <Codes p={p} />
                  <VariantChip p={p} />
                  <PackageChip p={p} />
                  {p.approval_status === "rejected" && p.rejection_reason && (
                    <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                      Reason: {p.rejection_reason}
                    </p>
                  )}
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Price">
              <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.price)}</span>
            </DataCardRow>
            <DataCardRow label="Stock">
              <span
                className={`font-bold ${p.stock < LOW_STOCK_THRESHOLD ? "text-warning-700" : ""}`}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {p.stock}
              </span>
            </DataCardRow>
            <DataCardActions>
              <Link href={`/seller/products/${p.id}`} className="text-orange-600 font-bold hover:text-orange-700">
                {editLabel(p)}
              </Link>
              <AddVariationLink p={p} />
            </DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5">Price</th>
              <th className="text-right px-4 py-2.5">Stock</th>
              <th className="text-right px-4 py-2.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {products.map(p => (
              <tr key={p.id}>
                <td className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 shrink-0 rounded-md overflow-hidden border border-ink-200">
                      <ProductImage src={p.images[0]} alt={p.name} width={44} height={44} className="object-cover w-full h-full" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-[12px] text-ink-500 mt-0.5">{meta(p)}</div>
                      <Codes p={p} />
                      <VariantChip p={p} />
                      <PackageChip p={p} />
                      {p.approval_status === "rejected" && p.rejection_reason && (
                        <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                          Reason: {p.rejection_reason}
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <ApprovalBadge status={p.approval_status} />
                </td>
                <td className="px-4 py-3 text-right font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(p.price)}
                </td>
                <td
                  className={`px-4 py-3 text-right font-bold ${p.stock < LOW_STOCK_THRESHOLD ? "text-warning-700" : ""}`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {p.stock}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <Link href={`/seller/products/${p.id}`} className="text-orange-600 font-bold hover:text-orange-700">
                    {editLabel(p)}
                  </Link>
                  {canAddVariation(p) && (
                    <>
                      <span className="text-ink-300 mx-2" aria-hidden>·</span>
                      <AddVariationLink p={p} />
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * A listing with no package size: delivery can only be charged at the flat
 * fee and Ekart cannot be booked for it. Links straight to the fix.
 */
function PackageChip({ p }: { p: SellerProduct }) {
  if (!p.package_missing || p.approval_status === "rejected") return null;
  return (
    <Link
      href={`/seller/products/package#p-${p.id}`}
      className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-pill bg-warning-50 text-warning-700 hover:underline"
    >
      No package size — add it
    </Link>
  );
}
