"use client";
import { useEffect, useRef, useState } from "react";

type LookupState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "found"; description: string }
  | { status: "not_found" }
  | { status: "unavailable" };

// Plain numeric entry (the live GST API only supports exact-code lookup, not
// keyword search) with a debounced description fetch so the seller/admin can
// confirm they've picked the right code. The description is shown only in
// this internal form — it's never persisted, so it can never reach a
// customer-facing page. A missing/misconfigured API key or an upstream
// failure ("unavailable") renders nothing rather than blocking entry —
// manual code + the 4–8 digit format check always work on their own.
//
// gstRate is a static, narrow reference (see lib/gst-rate-reference.ts) —
// not fetched from the live API, so it renders even when the description
// lookup is "unavailable". It's informational only, never wired into
// checkout/invoice math (that stays on the flat platform GST rate).
export function HsnCodeField({
  value,
  onChange,
  hasError
}: {
  value: string;
  onChange: (v: string) => void;
  hasError: boolean;
}) {
  const [lookup, setLookup] = useState<LookupState>({ status: "idle" });
  const [gstRate, setGstRate] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const code = value.trim();
    if (code.length < 4) {
      setLookup({ status: "idle" });
      setGstRate(null);
      return;
    }
    timer.current = setTimeout(() => {
      setLookup({ status: "loading" });
      fetch(`/api/hsn/lookup?code=${encodeURIComponent(code)}`)
        .then(r => r.json())
        .then((res: { ok: boolean; description?: string; reason?: string; typical_gst_rate_pct?: number | null }) => {
          setGstRate(typeof res.typical_gst_rate_pct === "number" ? res.typical_gst_rate_pct : null);
          if (res.ok) setLookup({ status: "found", description: res.description ?? "" });
          else if (res.reason === "not_found") setLookup({ status: "not_found" });
          else setLookup({ status: "unavailable" });
        })
        .catch(() => setLookup({ status: "unavailable" }));
    }, 400);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [value]);

  const rateNote = gstRate != null ? `~${gstRate}% GST (typical — confirm with your CA)` : null;

  return (
    <div>
      <input
        inputMode="numeric"
        value={value}
        onChange={e => onChange(e.target.value.replace(/\D/g, "").slice(0, 8))}
        placeholder="e.g. 84713010"
        className={`w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
          hasError ? "border-danger-500" : "border-ink-200"
        }`}
      />
      {lookup.status === "loading" && <p className="text-[12px] text-ink-500 mt-1">Looking up…</p>}
      {lookup.status === "found" && (
        <p className="text-[12px] text-ink-600 mt-1">
          {lookup.description}
          {rateNote && <span className="font-semibold text-ink-700"> · {rateNote}</span>}
        </p>
      )}
      {lookup.status === "not_found" && (
        <p className="text-[12px] text-warning-700 mt-1">
          Code not recognised — double-check it, or continue if you&apos;re sure it&apos;s right.
          {rateNote && <span className="text-ink-600"> · {rateNote}</span>}
        </p>
      )}
      {lookup.status === "unavailable" && rateNote && (
        <p className="text-[12px] text-ink-600 mt-1">{rateNote}</p>
      )}
    </div>
  );
}
