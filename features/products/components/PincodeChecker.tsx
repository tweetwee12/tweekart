"use client";
import { useCallback, useEffect, useState } from "react";
import { MapPin, Loader2 } from "lucide-react";

type Result = {
  serviceable: boolean;
  pincode: string;
  eta_days: number | null;
  cod_available: boolean;
  reason?: "invalid_pincode" | "not_configured" | "lookup_failed" | "not_serviceable";
};

const STORAGE_KEY = "tweekart_pincode";

function reasonCopy(reason: Result["reason"]): string {
  switch (reason) {
    case "invalid_pincode":
      return "Enter a valid 6-digit pincode";
    case "not_serviceable":
      return "Delivery not available to this pincode";
    case "not_configured":
      return "Delivery check is unavailable right now";
    default:
      return "Couldn't check delivery — try again";
  }
}

export function PincodeChecker() {
  const [pincode, setPincode] = useState("");
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);

  const check = useCallback(async (pin: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/serviceability?pincode=${encodeURIComponent(pin)}`);
      const data = (await res.json()) as Result;
      setResult(data);
      if (data.serviceable) {
        window.localStorage.setItem(STORAGE_KEY, pin);
        setEditing(false);
      }
    } catch {
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Restore + re-check the saved pincode on mount.
  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      setPincode(saved);
      void check(saved);
    } else {
      setEditing(true);
    }
  }, [check]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void check(pincode.trim());
  }

  const showResultRow = !editing && result?.serviceable;

  return (
    <div className="mt-4 text-[13px] text-ink-600">
      <div className="flex items-center gap-2 flex-wrap">
        <MapPin size={16} strokeWidth={1.75} className="shrink-0" />

        {showResultRow ? (
          <>
            <span>
              Deliver to <b className="text-ink-900">{result!.pincode}</b>
            </span>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-orange-600 font-bold hover:text-orange-700"
            >
              Change
            </button>
            <span className="ml-auto text-success-700 font-semibold">
              {result!.eta_days != null
                ? `Delivery in ${result!.eta_days} day${result!.eta_days === 1 ? "" : "s"}`
                : "Serviceable"}
            </span>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex items-center gap-2 flex-1">
            <span className="shrink-0">Deliver to</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
              placeholder="Pincode"
              aria-label="Delivery pincode"
              className="w-24 h-8 px-2 border border-ink-300 rounded text-sm outline-none focus:border-orange-500 transition-colors"
            />
            <button
              type="submit"
              disabled={loading || pincode.length !== 6}
              className="h-8 px-3 rounded bg-orange-500 text-white text-[12px] font-bold hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
            >
              {loading && <Loader2 size={12} className="animate-spin" />}
              Check
            </button>
          </form>
        )}
      </div>

      {/* COD note when serviceable */}
      {showResultRow && (
        <div className="mt-1.5 text-[12px] text-ink-500 pl-6">
          {result!.cod_available ? "Cash on delivery available" : "Prepaid only at this pincode"}
        </div>
      )}

      {/* Error / unavailable note */}
      {!loading && result && !result.serviceable && (
        <div className="mt-1.5 text-[12px] text-danger-700 font-semibold pl-6">
          {reasonCopy(result.reason)}
        </div>
      )}
    </div>
  );
}
