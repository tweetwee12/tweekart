import Link from "next/link";
import type { Paged, ProductPerformanceRow } from "@/features/admin/server/sales";
import { PAGE_SIZE, salesHref, type SalesQuery } from "@/features/admin/sales-query";
import { count, money } from "./format";
import { EmptyState, Pagination, SortTh, TD, TDN, THEAD, Th } from "./ui";

const RANKINGS = [
  { label: "Best selling", sort: "units", dir: "desc" },
  { label: "Highest revenue", sort: "gross", dir: "desc" },
  { label: "Lowest revenue", sort: "gross", dir: "asc" },
  { label: "Most refunded", sort: "refunded_units", dir: "desc" }
] as const;

/**
 * Products sold in the period. Rankings only order what actually sold — a
 * product with no sales in range is absent, not ranked last at zero.
 */
export function ProductPerformanceTable({ data, query }: { data: Paged<ProductPerformanceRow>; query: SalesQuery }) {
  const href = (sort: string, dir: "asc" | "desc") => salesHref(query, { sort, dir: dir === "desc" ? undefined : "asc", page: undefined });
  const sortProps = { active: query.sort, dir: query.dir, hrefFor: href };
  const noRefunds = query.sort === "refunded_units" && data.rows.every(r => r.refunded_units === 0);

  return (
    <>
      <div className="flex flex-wrap gap-2 px-4 py-3 border-b border-ink-100" role="group" aria-label="Rank by">
        {RANKINGS.map(r => {
          const on = query.sort === r.sort && query.dir === r.dir;
          return (
            <Link
              key={r.label}
              href={href(r.sort, r.dir)}
              scroll={false}
              className={`h-8 px-3 inline-flex items-center rounded-md text-[12px] font-bold ${
                on ? "bg-navy-800 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
              }`}
            >
              {r.label}
            </Link>
          );
        })}
      </div>
      {data.total === 0 ? (
        <EmptyState />
      ) : (
        <>
          {noRefunds && (
            <p className="px-4 pt-3 text-[12px] text-ink-500">No product had a refund in this period, so there is no refund ranking to show.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-[13px]">
              <thead className={THEAD}>
                <tr>
                  <Th align="left">Product</Th>
                  <Th align="left">SKU</Th>
                  <Th align="left">Seller</Th>
                  <Th align="left">Category</Th>
                  <SortTh label="Units sold" sortKey="units" {...sortProps} />
                  <SortTh label="Gross sales" sortKey="gross" {...sortProps} />
                  <SortTh label="Net sales" sortKey="net" {...sortProps} />
                  <SortTh label="Avg selling price" sortKey="asp" {...sortProps} />
                  <SortTh label="Refunded units" sortKey="refunded_units" {...sortProps} />
                  <Th>Current stock</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.rows.map(p => (
                  <tr key={p.product_id ?? p.product_name}>
                    <td className={TD}>
                      {p.product_id ? (
                        <Link href={`/admin/products/${p.product_id}/edit`} className="font-semibold text-navy-800 hover:underline block max-w-[280px] truncate">
                          {p.product_name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-ink-900 block max-w-[280px] truncate" title="This listing has since been deleted">
                          {p.product_name}
                        </span>
                      )}
                    </td>
                    <td className={`${TD} font-mono text-[12px] text-ink-600`}>{p.sku ?? "—"}</td>
                    <td className={`${TD} max-w-[160px] truncate`}>{p.seller_name ?? "—"}</td>
                    <td className={TD}>{p.category_name ?? "—"}</td>
                    <td className={`${TDN} font-semibold`}>{count(p.units)}</td>
                    <td className={TDN}>{money(p.gross)}</td>
                    <td className={TDN}>{money(p.net)}</td>
                    <td className={TDN}>{p.asp == null ? "—" : money(p.asp)}</td>
                    <td className={`${TDN} ${p.refunded_units ? "text-danger-700 font-semibold" : "text-ink-400"}`}>{p.refunded_units || "—"}</td>
                    <td className={TDN}>{p.current_stock == null ? "—" : count(p.current_stock)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={query.page} total={data.total} pageSize={PAGE_SIZE} hrefFor={pg => salesHref(query, { page: pg > 1 ? String(pg) : undefined })} />
          <p className="px-4 pb-3 text-[11px] text-ink-500">
            Average selling price is gross sales ÷ units, from the prices charged. Current stock is today&apos;s, not the stock at the time of sale.
          </p>
        </>
      )}
    </>
  );
}
