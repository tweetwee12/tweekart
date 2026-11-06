"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Give a listing an HSN code without opening the full product form.
 *
 * Goes through PUT /api/admin/hsn/listing, which writes `hsn_code` alone (so a
 * live listing is not sent back through review), refuses a code that is not in
 * the CBIC master, and audit-logs the change. The category hint fills the box
 * when clicked and is never saved on its own — choosing an HSN code is a GST
 * classification, and a person makes it.
 */
export function SetHsnInline({ productId, hint, hintCount }: { productId: string; hint: string | null; hintCount: number }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/hsn/listing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId, hsn_code: code.replace(/\D/g, ""), previous_code: null })
      });
      const out = await res.json().catch(() => ({ ok: false }));
      if (out.ok) {
        setMsg({ ok: true, text: "Saved" });
        router.refresh();
      } else {
        // The route's reasons are already sentences ("That code is not in the HSN master").
        setMsg({ ok: false, text: out.reason ?? "Not saved" });
      }
    } catch {
      setMsg({ ok: false, text: "Couldn't reach the server" });
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        value={code}
        onChange={e => setCode(e.target.value)}
        inputMode="numeric"
        placeholder="HSN code"
        aria-label="HSN code"
        className="h-8 w-28 rounded-md border border-ink-300 px-2 text-[12px] font-mono focus:outline-none focus:ring-2 focus:ring-orange-500"
      />
      <button
        type="button"
        onClick={save}
        disabled={busy || code.replace(/\D/g, "").length < 4}
        className="h-8 px-2.5 rounded-md border border-ink-300 text-[12px] font-bold hover:bg-ink-100 disabled:opacity-50"
      >
        {busy ? "Saving…" : "Set"}
      </button>
      {hint && (
        <button
          type="button"
          onClick={() => setCode(hint)}
          className="text-[11px] text-ink-500 hover:text-orange-600"
          title="The most-used code in this category. Check it fits before saving."
        >
          Category uses {hint} ({hintCount})
        </button>
      )}
      {msg && <span className={`text-[11px] font-semibold ${msg.ok ? "text-success-700" : "text-danger-700"}`}>{msg.text}</span>}
    </div>
  );
}
