"use client";
import { useEffect, useState } from "react";

function diff(endIso: string) {
  const ms = Math.max(0, new Date(endIso).getTime() - Date.now());
  const s = Math.floor(ms / 1000);
  return {
    d: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60,
    done: ms === 0
  };
}

export function CountdownTimer({
  endDate,
  label = "Ends in",
  doneLabel = "Sale ended"
}: {
  endDate: string;
  label?: string;
  doneLabel?: string;
}) {
  const [t, setT] = useState(() => diff(endDate));

  useEffect(() => {
    const id = setInterval(() => setT(diff(endDate)), 1000);
    return () => clearInterval(id);
  }, [endDate]);

  if (t.done) return <span className="text-sm text-ink-500 font-semibold">{doneLabel}</span>;

  const cell = (n: number, l: string) => (
    <span className="inline-flex flex-col items-center px-2.5 py-1 bg-navy-800 text-white rounded-md min-w-[44px]">
      <span className="font-display font-extrabold text-base leading-tight" style={{ fontVariantNumeric: "tabular-nums" }}>
        {String(n).padStart(2, "0")}
      </span>
      <span className="text-[9px] tracking-wider uppercase text-white/60">{l}</span>
    </span>
  );

  return (
    <div className="inline-flex items-center gap-1.5" aria-live="polite">
      <span className="text-[11px] font-extrabold uppercase tracking-wider text-danger-500 mr-1">{label}</span>
      {t.d > 0 && cell(t.d, "days")}
      {cell(t.h, "hrs")}
      {cell(t.m, "min")}
      {cell(t.s, "sec")}
    </div>
  );
}
