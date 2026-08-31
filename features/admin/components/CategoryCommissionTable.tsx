"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Percent } from "lucide-react";
import { DataCard, DataCardList, DataCardHeader } from "@/components/DataCard";
import type { CategoryCommissionRow } from "@/features/admin/server/categoryCommission";

export function CategoryCommissionTable({ categories }: { categories: CategoryCommissionRow[] }) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [value, setValue] = useState<string>("");
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function save(id: string) {
    setPendingId(id);
    await fetch(`/api/admin/categories/${id}/commission`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pct: Number(value) })
    });
    setEditingId(null);
    setPendingId(null);
    router.refresh();
  }

  const commissionCell = (c: CategoryCommissionRow) =>
    editingId === c.id ? (
      <div className="inline-flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={100}
          step="0.1"
          defaultValue={c.commission_pct}
          onChange={e => setValue(e.target.value)}
          autoFocus
          className="w-20 h-8 px-2 border border-ink-200 rounded text-sm text-right"
        />
        <button
          type="button"
          onClick={() => save(c.id)}
          disabled={pendingId === c.id}
          className="text-[12px] font-bold text-orange-600 hover:text-orange-700 px-2"
        >
          Save
        </button>
        <button type="button" onClick={() => setEditingId(null)} className="text-[12px] text-ink-500 px-2">
          Cancel
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => {
          setEditingId(c.id);
          setValue(String(c.commission_pct));
        }}
        className="inline-flex items-center gap-1 text-[13px] font-bold text-orange-600 hover:text-orange-700"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <Percent size={12} strokeWidth={1.75} />
        {c.commission_pct}%
      </button>
    );

  if (categories.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No categories yet.
      </div>
    );
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {categories.map(c => (
          <DataCard key={`m-${c.id}`}>
            <DataCardHeader trailing={commissionCell(c)}>
              <div className="font-semibold">{c.name}</div>
              {c.category_tag && <div className="font-mono text-[11px] text-ink-500">{c.category_tag}</div>}
            </DataCardHeader>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Category</th>
              <th className="text-left px-4 py-2.5">Tag</th>
              <th className="text-right px-4 py-2.5">Platform commission</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {categories.map(c => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-semibold">{c.name}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-500">{c.category_tag ?? "—"}</td>
                <td className="px-4 py-3 text-right">{commissionCell(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
