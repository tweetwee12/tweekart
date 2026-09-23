"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { HsnCodeField } from "@/components/HsnCodeField";
import type { InvalidHsnListing } from "@/features/admin/server/hsn";

/**
 * Fix listings whose HSN code is not a real code.
 *
 * These exist because the product form only ever checked "4–8 digits", so
 * 00000000 and 123456 got saved. Each one needs a real code, and picking one is
 * a GST classification decision, so this screen assists rather than decides:
 *
 *  - A **safe suggestion** is offered only where the typed code shortens to a
 *    real one (62089100 → 620891). That keeps the seller's own classification
 *    and merely makes it valid, so it is prefilled and one click applies it.
 *  - The **most-used code in the same category** is shown as a hint to click,
 *    never prefilled. It is right for a coherent category and wrong for a
 *    grab-bag one — in this catalogue it would file a portable fan under
 *    "laser jet printer".
 *  - Everything else starts blank, and the picker searches the full master.
 */
export function InvalidHsnFixer() {
  const [items, setItems] = useState<InvalidHsnListing[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/hsn/listing");
      const data = (await res.json()) as { ok: boolean; items?: InvalidHsnListing[] };
      if (!data.ok) throw new Error();
      setItems(data.items ?? []);
      // Prefill only the safe, mechanical suggestions.
      const pre: Record<string, string> = {};
      for (const it of data.items ?? []) if (it.suggestion_kind === "ancestor" && it.suggestion) pre[it.product_id] = it.suggestion;
      setPicked(p => ({ ...pre, ...p }));
    } catch {
      setError("Couldn't load the affected listings.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function apply(item: InvalidHsnListing) {
    const code = (picked[item.product_id] ?? "").trim();
    if (!code) return;
    setSaving(item.product_id);
    setError(null);
    try {
      const res = await fetch("/api/admin/hsn/listing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: item.product_id, hsn_code: code, previous_code: item.bad_code })
      });
      const data = (await res.json()) as { ok: boolean; reason?: string };
      if (!data.ok) throw new Error(data.reason ?? "Couldn't save.");
      setDone(d => ({ ...d, [item.product_id]: code }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  async function applyAllSafe() {
    if (!items) return;
    setBulk(true);
    setError(null);
    for (const it of items) {
      if (done[it.product_id]) continue;
      if (it.suggestion_kind !== "ancestor" || !it.suggestion) continue;
      await apply({ ...it });
    }
    setBulk(false);
    await load();
  }

  if (items === null) {
    return <p className="px-5 py-8 text-center text-sm text-ink-500">Loading affected listings…</p>;
  }

  const outstanding = items.filter(i => !done[i.product_id]);
  const safeCount = outstanding.filter(i => i.suggestion_kind === "ancestor").length;

  if (outstanding.length === 0) {
    return (
      <p className="px-5 py-8 text-center text-sm text-success-700 font-semibold">
        Every listing now carries a real HSN code.
      </p>
    );
  }

  return (
    <div>
      <div className="px-4 md:px-5 py-3.5 border-b border-ink-100 flex flex-wrap items-center gap-3 justify-between">
        <p className="text-[12.5px] text-ink-600 max-w-2xl">
          {outstanding.length} listing{outstanding.length === 1 ? "" : "s"} still carry a code that is not in the HSN
          master. Picking the right code is a GST classification decision, so only the mechanical fixes are prefilled —
          the rest need your judgement.
        </p>
        {safeCount > 0 && (
          <button
            type="button"
            onClick={applyAllSafe}
            disabled={bulk}
            className="h-9 px-3.5 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-50 shrink-0"
          >
            {bulk ? "Applying…" : `Apply ${safeCount} prefilled fix${safeCount === 1 ? "" : "es"}`}
          </button>
        )}
      </div>

      {error && (
        <p className="mx-4 md:mx-5 mt-3 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </p>
      )}

      <ul className="divide-y divide-ink-100">
        {items.map(item => {
          const fixedTo = done[item.product_id];
          return (
            <li key={item.product_id} className="px-4 md:px-5 py-3.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-[12.5px] font-bold text-danger-700">{item.bad_code}</span>
                <span className="text-[13px] font-semibold">{item.product_name}</span>
                {item.category_name && <span className="text-[11.5px] text-ink-500">{item.category_name}</span>}
                {item.seller_name && <span className="text-[11.5px] text-ink-400">· {item.seller_name}</span>}
                {!item.visible && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-600">HIDDEN</span>
                )}
              </div>

              {fixedTo ? (
                <p className="mt-1.5 text-[13px] text-success-700 font-semibold inline-flex items-center gap-1.5">
                  <Check size={14} strokeWidth={2.25} /> Now {fixedTo}
                </p>
              ) : (
                <>
                  {item.suggestion_kind === "ancestor" && item.suggestion && (
                    <p className="mt-1 text-[12px] text-ink-600">
                      Prefilled <span className="font-mono font-bold">{item.suggestion}</span> — the same code shortened
                      until it is real ({item.suggestion_description}).
                    </p>
                  )}
                  {item.suggestion_kind !== "ancestor" && item.hint_code && (
                    <p className="mt-1 text-[12px] text-ink-600">
                      Most used in {item.category_name ?? "this category"}:{" "}
                      <button
                        type="button"
                        onClick={() => setPicked(p => ({ ...p, [item.product_id]: item.hint_code! }))}
                        className="font-mono font-bold text-orange-600 hover:text-orange-700 underline"
                      >
                        {item.hint_code}
                      </button>{" "}
                      <span className="text-ink-500">
                        ({item.hint_description?.slice(0, 60)}) — check it actually fits this product.
                      </span>
                    </p>
                  )}
                  {item.suggestion_kind !== "ancestor" && !item.hint_code && (
                    <p className="mt-1 text-[12px] text-warning-700 inline-flex items-center gap-1.5">
                      <AlertTriangle size={13} strokeWidth={2} />
                      No evidence to go on — search for the right code.
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-start gap-2">
                    <div className="flex-1 min-w-[280px]">
                      <HsnCodeField
                        value={picked[item.product_id] ?? ""}
                        onChange={v => setPicked(p => ({ ...p, [item.product_id]: v }))}
                        hasError={false}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => apply(item)}
                      disabled={!picked[item.product_id] || saving === item.product_id || bulk}
                      className="h-10 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {saving === item.product_id ? "Saving…" : "Apply"}
                    </button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
