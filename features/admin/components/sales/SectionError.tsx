"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCw } from "lucide-react";

/** A section that failed to load says so and offers a retry — it never falls back to zeros. */
export function SectionError({ title, onRetry }: { title: string; onRetry?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="bg-white border border-danger-100 rounded-xl p-5 flex flex-wrap items-center gap-3" role="alert">
      <span className="w-10 h-10 rounded-lg grid place-items-center bg-danger-50 text-danger-700 shrink-0">
        <AlertTriangle size={18} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-bold text-sm text-ink-900">{title} could not be loaded</div>
        <div className="text-[12px] text-ink-500">Nothing is shown in its place rather than a wrong figure. Try again in a moment.</div>
      </div>
      <button
        type="button"
        onClick={() => (onRetry ? onRetry() : start(() => router.refresh()))}
        disabled={pending}
        className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white text-[13px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-60"
      >
        <RotateCw size={14} strokeWidth={2} className={pending ? "animate-spin" : ""} />
        Retry
      </button>
    </div>
  );
}
