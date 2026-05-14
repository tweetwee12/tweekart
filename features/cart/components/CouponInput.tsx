"use client";
import { Tag } from "lucide-react";
import { useState } from "react";

// Coupon application is a stub — wire to /api/cart/coupon once that endpoint exists.
// For now this just shows the design-system anatomy and surfaces a stub error.
export function CouponInput() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function apply() {
    if (!code.trim()) return;
    setPending(true);
    setStatus(null);
    // TODO: POST /api/cart/coupon { code }
    await new Promise(r => setTimeout(r, 350));
    setPending(false);
    setStatus({ ok: false, msg: "Coupon system coming soon" });
  }

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 px-3.5 py-2.5 bg-orange-50 rounded-md">
        <Tag size={16} strokeWidth={1.75} className="text-orange-600 shrink-0" />
        <input
          value={code}
          onChange={e => setCode(e.target.value.toUpperCase())}
          placeholder="Coupon code · TWEEK40"
          className="flex-1 bg-transparent outline-none text-[13px] font-ui placeholder:text-ink-500"
          maxLength={32}
        />
        <button
          type="button"
          onClick={apply}
          disabled={pending}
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
