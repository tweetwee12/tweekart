"use client";
import { Tag, X } from "lucide-react";
import { useState } from "react";
import { useCart } from "../CartProvider";

export function CouponInput() {
  const { cart, applyCoupon, removeCoupon } = useCart();
  const applied = cart.coupon;
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function apply() {
    if (!code.trim() || pending) return;
    setPending(true);
    setStatus(null);
    const result = await applyCoupon(code);
    setPending(false);
    if (result.ok) {
      setCode("");
      setStatus(null);
    } else {
      setStatus({ ok: false, msg: result.message ?? "Couldn't apply coupon" });
    }
  }

  async function remove() {
    if (pending) return;
    setPending(true);
    await removeCoupon();
    setPending(false);
    setStatus(null);
  }

  if (applied) {
    return (
      <div className="mt-3">
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-success-50 rounded-md">
          <Tag size={16} strokeWidth={1.75} className="text-success-700 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-success-800 truncate">{applied.label}</div>
          </div>
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            aria-label="Remove coupon"
            className="text-success-700 hover:text-success-900 disabled:opacity-50"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 px-3.5 py-2.5 bg-orange-50 rounded-md">
        <Tag size={16} strokeWidth={1.75} className="text-orange-600 shrink-0" />
        <input
          value={code}
          onChange={e => setCode(e.target.value.toUpperCase())}
          onKeyDown={e => { if (e.key === "Enter") void apply(); }}
          placeholder="Coupon code · TWEEK40"
          className="flex-1 bg-transparent outline-none text-[13px] font-ui placeholder:text-ink-500"
          maxLength={32}
        />
        <button
          type="button"
          onClick={apply}
          disabled={pending || !code.trim()}
          className="text-xs font-bold text-orange-600 hover:text-orange-700 disabled:opacity-50"
        >
          {pending ? "…" : "APPLY"}
        </button>
      </div>
      {status && (
        <p
          className={`text-[12px] mt-1.5 font-semibold ${
            status.ok ? "text-success-700" : "text-danger-700"
          }`}
        >
          {status.msg}
        </p>
      )}
    </div>
  );
}
