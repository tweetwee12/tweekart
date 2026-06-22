"use client";
import { Check } from "lucide-react";

const STEPS = ["Cart", "Address", "Payment", "Confirmation"] as const;

export function CheckoutStepper({ step }: { step: 1 | 2 | 3 | 4 }) {
  return (
    <>
      {/* Mobile: compact label + segmented progress (the full row overflows phones). */}
      <div className="md:hidden mb-5">
        <div className="flex items-baseline justify-between mb-2">
          <span className="font-display font-extrabold text-base">{STEPS[step - 1]}</span>
          <span className="text-[12px] font-semibold text-ink-500">
            Step {step} of {STEPS.length}
          </span>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {STEPS.map((label, i) => (
            <span
              key={label}
              className={`h-1.5 flex-1 rounded-pill ${i + 1 <= step ? "bg-orange-500" : "bg-ink-200"}`}
            />
          ))}
        </div>
      </div>

      {/* Desktop: full labelled stepper. */}
      <ol className="hidden md:flex items-center gap-2 mb-7" aria-label="Checkout progress">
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
                    ? "bg-orange-500 text-white"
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
    </>
  );
}
