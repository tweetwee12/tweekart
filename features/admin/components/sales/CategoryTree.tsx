"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CategoryNode } from "@/features/admin/server/sales";
import { count, money } from "./format";
import { EmptyState, THEAD, Th } from "./ui";

const LEVEL = ["", "Category", "Subcategory", "Brand", "Product"];

/**
 * Category → subcategory → brand → product. Every level carries its own
 * totals from the database: orders are counted distinct per level, so a
 * category's orders are not the sum of its brands' (one order can span two).
 */
export function CategoryTree({ roots }: { roots: CategoryNode[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(roots.slice(0, 1).map(r => r.key)));
  if (roots.length === 0) return <EmptyState />;
  const toggle = (k: string) =>
    setOpen(s => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const rows: Array<{ node: CategoryNode; depth: number }> = [];
  const walk = (n: CategoryNode, depth: number) => {
    rows.push({ node: n, depth });
    if (open.has(n.key)) n.children.forEach(c => walk(c, depth + 1));
  };
  roots.forEach(r => walk(r, 0));

  return (
    <div className="overflow-x-auto">
      <div className="flex justify-end gap-3 px-4 py-2 text-[12px] font-bold">
        <button type="button" className="text-ink-600 hover:text-ink-900" onClick={() => {
          const all = new Set<string>();
          const add = (n: CategoryNode) => { if (n.children.length) { all.add(n.key); n.children.forEach(add); } };
          roots.forEach(add);
          setOpen(all);
        }}>
          Expand all
        </button>
        <button type="button" className="text-ink-600 hover:text-ink-900" onClick={() => setOpen(new Set())}>
          Collapse all
        </button>
      </div>
      <table className="w-full min-w-[920px] text-[13px]">
        <thead className={THEAD}>
          <tr>
            <Th align="left">Category → subcategory → brand → product</Th>
            <Th>Gross sales</Th>
            <Th>Net sales</Th>
            <Th>Units sold</Th>
            <Th>Orders</Th>
            <Th>Commission</Th>
            <Th>Refunds</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map(({ node: n, depth }) => {
            const expandable = n.children.length > 0;
            return (
              <tr key={n.key} className={depth === 0 ? "bg-white" : "bg-ink-50"}>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1.5" style={{ paddingLeft: depth * 20 }}>
                    {expandable ? (
                      <button
                        type="button"
                        onClick={() => toggle(n.key)}
                        aria-expanded={open.has(n.key)}
                        aria-label={`${open.has(n.key) ? "Collapse" : "Expand"} ${n.label}`}
                        className="w-6 h-6 grid place-items-center rounded hover:bg-ink-100 text-ink-600"
                      >
                        <ChevronRight size={14} strokeWidth={2.25} className={`transition-transform ${open.has(n.key) ? "rotate-90" : ""}`} />
                      </button>
                    ) : (
                      <span className="w-6" />
                    )}
                    {n.level === 4 && n.product_id ? (
                      <Link href={`/admin/products/${n.product_id}/edit`} className="text-navy-800 hover:underline truncate max-w-[360px]">
                        {n.label}
                      </Link>
                    ) : (
                      <span className={`truncate max-w-[360px] ${n.level === 1 ? "font-bold text-ink-900" : n.level === 2 ? "font-semibold text-ink-900" : "text-ink-700"}`}>
                        {n.label}
                      </span>
                    )}
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400 ml-1">{LEVEL[n.level]}</span>
                  </div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">{money(n.gross)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(n.net)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{count(n.units)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{count(n.orders)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(n.commission)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${n.refunds ? "text-danger-700" : "text-ink-400"}`}>{n.refunds ? `−${money(n.refunds)}` : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
