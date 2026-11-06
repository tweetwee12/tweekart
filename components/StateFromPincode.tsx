"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { GST_STATES, stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";

/** Indian states and union territories, as the address form offers them. */
const STATE_OPTIONS = GST_STATES.filter(s => s.code !== "96" && s.code !== "97")
  .map(s => s.name)
  .sort((a, b) => a.localeCompare(b));

/**
 * The State field of an address form, decided by the pincode.
 *
 * Typed states produced "WAST BANGAL", "W", district names and once a shop
 * name, and GST is keyed on the state. So once the pincode is known the state
 * is filled from it and shown locked; the server does the same on save
 * (lib/address-state.ts), so this is the courtesy, not the control. If the
 * pincode can't be looked up, the customer picks from the list instead of
 * typing — never free text.
 */
export function StateFromPincode({
  pincode,
  value,
  onChange,
  hasError,
  className,
  id
}: {
  /** Forwarded to the input/select so a wrapping <label htmlFor> names it. */
  id?: string;
  pincode: string;
  value: string;
  onChange: (state: string) => void;
  hasError?: boolean;
  className?: string;
}) {
  const pin = pincode.trim();
  const valid = /^[1-9][0-9]{5}$/.test(pin);
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "failed">("idle");

  useEffect(() => {
    if (!valid) {
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/pincode?pincode=${pin}`);
        const data = (await res.json()) as { ok?: boolean; state?: string };
        if (cancelled) return;
        if (data.ok && data.state) {
          const code = stateCodeFromName(data.state);
          onChange((code && stateNameFromCode(code)) || data.state);
          setStatus("found");
        } else {
          setStatus("failed");
        }
      } catch {
        if (!cancelled) setStatus("failed");
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // onChange is the parent's setter; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, valid]);

  if (status === "found") {
    return (
      <div>
        <input id={id} value={value} readOnly aria-readonly className={`${className ?? ""} bg-ink-50 text-ink-700 cursor-default`} />
        <p className="text-[11px] text-ink-500 mt-1">From the pincode</p>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className={`${className ?? ""} flex items-center gap-2 text-ink-500`}>
        <Loader2 size={14} className="animate-spin" /> Finding the state…
      </div>
    );
  }

  // No pincode yet, or it could not be looked up: pick, never type.
  const known = value && STATE_OPTIONS.includes(value) ? value : "";
  return (
    <div>
      <select
        id={id}
        value={known}
        onChange={e => onChange(e.target.value)}
        className={`${className ?? ""} ${hasError ? "border-danger-500" : ""}`}
      >
        <option value="">{valid ? "Choose your state" : "Enter the pincode, or choose"}</option>
        {STATE_OPTIONS.map(s => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      {status === "failed" && (
        <p className="text-[11px] text-warning-700 mt-1">We couldn&apos;t look up this pincode — choose your state.</p>
      )}
    </div>
  );
}
