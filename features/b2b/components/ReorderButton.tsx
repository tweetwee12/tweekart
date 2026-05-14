"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";

export function ReorderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reorder() {
    setPending(true);
    setError(null);
    const res = await fetch("/api/b2b/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: orderId })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setError("Couldn't reorder. Try again.");
      return;
    }
    setResult({ added: data.added, skipped: (data.skipped ?? []).length });
    // After a short pause, route the buyer to the cart so they can review/adjust.
    setTimeout(() => router.push("/b2b/cart"), 1200);
  }

  return (
    <div className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={reorder}
        disabled={pending}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-b2b-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-navy-800"
      >
        <RotateCcw size={14} strokeWidth={1.75} />
        {pending ? "Adding…" : result ? `Added ${result.added}` : "Reorder"}
      </button>
      {result && result.skipped > 0 && (
        <span className="text-[11px] text-warning-700 font-semibold mt-1">
          {result.skipped} item{result.skipped === 1 ? "" : "s"} skipped
        </span>
      )}
      {error && <span className="text-[11px] text-danger-700 font-semibold mt-1">{error}</span>}
    </div>
  );
}
