"use client";
import { useCallback, useEffect, useState } from "react";
import { MapPin, Loader2 } from "lucide-react";
import { rupees } from "@/lib/format";

// The API also quotes delivery charges and COD, shown under the ETA once a
// pincode is set (the per-seller parcel split still comes at checkout).
type Result = {
  serviceable: boolean;
  pincode: string;
  eta_days: number | null;
  in_stock?: boolean;
  cod_available?: boolean;
  delivery_fee?: number;
  delivery_fee_cod?: number;
  reason?:
    | "invalid_pincode"
    | "not_configured"
    | "lookup_failed"
    | "not_serviceable"
    | "product_not_found"
    | "package_not_stated"
    | "own_state_only";
  /** With own_state_only: the one state this seller delivers within. */
  seller_state?: string | null;
};

const STORAGE_KEY = "tweekart_pincode";

function reasonCopy(result: Result): string {
  switch (result.reason) {
    // GST law: a seller with no GSTIN (or a composition one) sells only within
    // their own state (migration 102). Checkout would refuse it, so say it here.
    case "own_state_only":
      return result.seller_state
        ? `This seller delivers only within ${result.seller_state}`
        : "This seller does not deliver to this pincode";
    case "invalid_pincode":
      return "Enter a valid 6-digit pincode";
    case "not_serviceable":
      return "Delivery not available to this pincode";
    // Both of these are our problem, not the buyer's, and neither is something
    // they can act on — so they get the same neutral line rather than an
    // internal explanation about missing package data or API credentials.
    case "package_not_stated":
    case "not_configured":
      return "Delivery check is unavailable for this item";
    case "product_not_found":
      return "This item is no longer available";
    default:
      return "Couldn't check delivery — try again";
  }
}

/**
 * "Do you deliver this to my pincode, and when?"
 *
 * `productSlug` makes the answer specific to this listing: it is checked
 * against the product's real weight and box, so a heavy item correctly reports
 * as undeliverable to a pincode a small one reaches. Without it the component
 * falls back to the generic site-wide serviceability check.
 */
export function PincodeChecker({ productSlug }: { productSlug?: string }) {
  const [pincode, setPincode] = useState("");
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);

  const check = useCallback(
    async (pin: string) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ pincode: pin });
        if (productSlug) qs.set("slug", productSlug);
        const res = await fetch(`/api/serviceability?${qs}`);
        const data = (await res.json()) as Result;
        setResult(data);
        if (data.serviceable) {
          try {
            window.localStorage.setItem(STORAGE_KEY, pin);
          } catch {
            // Private browsing or blocked storage — the check still worked.
          }
          setEditing(false);
        }
      } catch {
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [productSlug]
  );

  // Restore + re-check the saved pincode on mount. Re-checked rather than
  // trusted: it is a different product than the one it was saved on.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      saved = null;
    }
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
                : "Delivery available"}
            </span>
            {/* What delivery costs to this pincode, and whether COD is on —
                known here, so said here rather than at checkout. */}
            {typeof result!.delivery_fee === "number" && (
              <span className="basis-full pl-6 text-ink-600">
                {result!.delivery_fee === 0 ? "Free delivery" : `Delivery ${rupees(result!.delivery_fee)}`}
                {result!.cod_available === false
                  ? " · Prepaid only (no cash on delivery)"
                  : typeof result!.delivery_fee_cod === "number" && result!.delivery_fee_cod !== result!.delivery_fee
                    ? ` · Cash on delivery available (${rupees(result!.delivery_fee_cod)} delivery)`
                    : " · Cash on delivery available"}
              </span>
            )}
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex items-center gap-2 flex-1">
            <span className="shrink-0">Deliver to</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pincode}
              onChange={e => setPincode(e.target.value.replace(/\D/g, ""))}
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

      {showResultRow && result!.in_stock === false && (
        <div className="mt-1 text-[12px] text-danger-700 font-semibold pl-6">Out of stock</div>
      )}

      {!loading && result && !result.serviceable && (
        <div className="mt-1.5 text-[12px] text-danger-700 font-semibold pl-6">{reasonCopy(result)}</div>
      )}
    </div>
  );
}
