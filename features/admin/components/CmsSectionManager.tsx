"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, ArrowDown } from "lucide-react";

type Section = {
  id: string;
  kind: string;
  slot: string;
  position: number;
  active: boolean;
  payload: Record<string, unknown>;
};

// No drag-and-drop dep — just position numbers + up/down buttons.
// Position-number inputs let a curator type any value, "Save order" persists.
export function CmsSectionManager({
  initial,
  surface,
  notice
}: {
  initial: Section[];
  surface: string;
  // Shown above the list when something outside it overrides what renders —
  // currently the "show all products on the home page" switch.
  notice?: string;
}) {
  const router = useRouter();
  const [items, setItems] = useState(() => [...initial].sort((a, b) => a.position - b.position));
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  function move(idx: number, dir: -1 | 1) {
    const next = [...items];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    next.forEach((it, i) => (it.position = i));
    setItems(next);
  }
  function toggle(id: string, active: boolean) {
    setItems(prev => prev.map(it => (it.id === id ? { ...it, active } : it)));
  }
  function setPos(id: string, value: number) {
    setItems(prev => prev.map(it => (it.id === id ? { ...it, position: value } : it)));
  }

  async function save() {
    setPending(true);
    await fetch("/api/admin/cms/sections", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surface, items: items.map(it => ({ id: it.id, position: it.position, active: it.active })) })
    });
    setPending(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <h2 className="font-display font-extrabold text-base capitalize">{surface} sections</h2>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : saved ? "Saved" : "Save order"}
        </button>
      </header>
      {notice && (
        <p className="mx-5 mt-4 text-[12px] text-ink-600 bg-ink-50 border border-ink-200 rounded-md px-3.5 py-2.5">
          {notice}
        </p>
      )}
      <ul className="divide-y divide-ink-100">
        {items
          .map((it, idx) => ({ it, idx }))
          .sort((a, b) => a.it.position - b.it.position)
          .map(({ it, idx }) => (
            <li key={it.id} className="px-5 py-3 flex items-center gap-3">
              <div className="flex flex-col">
                <button
                  type="button"
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30"
                  aria-label="Move up"
                >
                  <ArrowUp size={14} strokeWidth={1.75} className="mx-auto" />
                </button>
                <button
                  type="button"
                  onClick={() => move(idx, 1)}
                  disabled={idx === items.length - 1}
                  className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30"
                  aria-label="Move down"
                >
                  <ArrowDown size={14} strokeWidth={1.75} className="mx-auto" />
                </button>
              </div>
              <input
                type="number"
                value={it.position}
                onChange={e => setPos(it.id, Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                className="w-14 h-9 px-2 border border-ink-200 rounded text-sm text-center"
                style={{ fontVariantNumeric: "tabular-nums" }}
              />
              <div className="flex-1">
                <div className="font-semibold text-sm">{it.kind}</div>
                <div className="text-[12px] text-ink-500">{it.slot}</div>
              </div>
              <label className="flex items-center gap-2 text-[13px] font-semibold">
                <input
                  type="checkbox"
                  checked={it.active}
                  onChange={e => toggle(it.id, e.target.checked)}
                  className="accent-[var(--tk-orange-500)]"
                />
                Visible
              </label>
            </li>
          ))}
      </ul>
    </section>
  );
}
