"use client";
import { Check } from "lucide-react";

const STEPS = ["Bulk cart", "Address", "Bank transfer", "Submitted"] as const;

export function B2BCheckoutStepper({ step }: { step: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="flex items-center gap-2 mb-7" aria-label="B2B checkout progress">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "current" : "pending";
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={`w-7 h-7 rounded-pill flex items-center justify-center text-xs font-extrabold ${
                state === "done"
                  ? "bg-success-500 text-white"
                  : state === "current"
                  ? "bg-b2b-500 text-white"
                  : "bg-ink-100 text-ink-500"
              }`}
              aria-current={state === "current" ? "step" : undefined}
            >
              {state === "done" ? <Check size={14} strokeWidth={2.5} /> : n}
            </span>
            <span
              className={`text-[13px] ${
                state === "current" ? "font-bold text-ink-900" : state === "done" ? "text-ink-900" : "text-ink-500"
              }`}
            >
              {label}
            </span>
            {i < STEPS.length - 1 && (
              <span className={`w-8 h-0.5 ${n < step ? "bg-success-500" : "bg-ink-200"}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
