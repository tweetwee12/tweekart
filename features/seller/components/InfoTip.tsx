"use client";
import { Info } from "lucide-react";

// Small hover/focus tooltip anchored to an info icon. Supplementary help only —
// the surrounding label already carries the primary meaning, so hover-only
// discovery is acceptable; it is still keyboard-reachable (focus-within).
export function InfoTip({ text, label }: { text: string; label?: string }) {
  return (
    <span className="relative inline-flex items-center group align-middle">
      <button
        type="button"
        aria-label={label ?? "More information"}
        className="text-ink-400 hover:text-ink-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-full"
      >
        <Info size={13} strokeWidth={2} />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-1.5 w-max max-w-[220px] -translate-x-1/2 whitespace-normal rounded-md bg-navy-900 px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-white opacity-0 shadow-lg transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
