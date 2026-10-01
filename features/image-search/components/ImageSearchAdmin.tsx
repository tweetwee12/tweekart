"use client";
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

type Status = {
  ok: boolean;
  configured: boolean;
  service_healthy: boolean;
  version: string;
  model: { status: string; dims: number | null; revision: string; activated_at: string | null } | null;
  counts: Record<string, { images: number; products: number }>;
  queue: number;
  gaveUp: number;
  recentFailures: Array<{ product_id: string; image_url: string; last_error: string | null; attempts: number; updated_at: string }>;
};

/** Admin view of the search-by-photo index (migration 095). */
export function ImageSearchAdmin() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/image-search", { cache: "no-store" });
    setS((await res.json()) as Status);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: string, label: string) {
    setBusy(action);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/image-search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action })
      });
      const out = await res.json().catch(() => ({}));
      setMessage(out.ok ? `${label}: ${JSON.stringify({ ...out, ok: undefined })}` : `${label} failed: ${out.reason ?? res.status}`);
    } finally {
      setBusy(null);
      void load();
    }
  }

  if (!s) return <div className="text-sm text-ink-500 inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>;
  const n = (k: string) => s.counts[k]?.images ?? 0;
  const tile = (label: string, value: string | number, tone = "text-ink-900") => (
    <div className="bg-white border border-ink-200 rounded-xl p-4">
      <div className="text-[12px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className={`font-display font-extrabold text-2xl mt-1 tabular-nums ${tone}`}>{value}</div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-ink-200 rounded-xl p-4 text-sm text-ink-700 space-y-1">
        <div>
          Model version <span className="font-mono">{s.version}</span>
          {s.model ? (
            <>
              {" "}· {s.model.dims} dims · revision <span className="font-mono">{s.model.revision.slice(0, 10)}</span> ·{" "}
              <b>{s.model.status}</b>
            </>
          ) : (
            " · not registered yet (runs on the first indexing run)"
          )}
        </div>
        <div>
          Feature {s.configured ? <b className="text-success-700">on</b> : <b className="text-danger-700">off (IMAGE_SEARCH_ENABLED / service URL / key)</b>} · inference
          service {s.service_healthy ? <b className="text-success-700">healthy</b> : <b className="text-danger-700">unreachable</b>}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {tile("Indexed images", n("indexed"), "text-success-700")}
        {tile("Products indexed", s.counts.indexed?.products ?? 0)}
        {tile("Pending", n("pending"))}
        {tile("Failed (retrying)", n("failed") - s.gaveUp, n("failed") ? "text-warning-700" : "text-ink-900")}
        {tile("Gave up", s.gaveUp, s.gaveUp ? "text-danger-700" : "text-ink-900")}
      </div>
      <p className="text-[13px] text-ink-600">Products waiting to be checked for image changes: {s.queue}</p>

      <div className="flex flex-wrap gap-2">
        {[
          ["run", "Run indexing now (≈1 min)"],
          ["enqueue_all", "Re-queue every product"],
          ["retry", "Retry failed images"],
          ["activate", "Make this version live"]
        ].map(([action, label]) => (
          <button
            key={action}
            type="button"
            disabled={!!busy || !s.configured}
            onClick={() => void act(action, label)}
            className="h-10 px-4 rounded-md border border-ink-300 bg-white text-[13px] font-semibold text-ink-800 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {busy === action && <Loader2 size={14} className="animate-spin" />}
            {label}
          </button>
        ))}
      </div>
      {message && <p className="text-[12px] font-mono text-ink-700 break-all">{message}</p>}

      {s.recentFailures.length > 0 && (
        <section className="bg-white border border-ink-200 rounded-xl p-4">
          <h2 className="font-display font-extrabold text-base mb-2">Recent failures</h2>
          <table className="w-full text-[12px]">
            <thead className="text-ink-500 text-left">
              <tr><th className="py-1">Image</th><th>Error</th><th>Attempts</th><th>When</th></tr>
            </thead>
            <tbody>
              {s.recentFailures.map(f => (
                <tr key={f.product_id + f.image_url} className="border-t border-ink-100">
                  <td className="py-1.5 pr-2 max-w-[280px] truncate"><a href={f.image_url} target="_blank" rel="noreferrer" className="text-orange-600 hover:underline">{f.image_url.split("/").pop()}</a></td>
                  <td className="pr-2 font-mono">{f.last_error}</td>
                  <td className="pr-2 tabular-nums">{f.attempts}</td>
                  <td className="tabular-nums">{new Date(f.updated_at).toLocaleString("en-IN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
