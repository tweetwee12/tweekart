import type { CartSummary } from "../types";
import { rupees } from "@/lib/format";

function Row({
  label,
  value,
  tone
}: {
  label: string;
  value: string;
  tone?: "success" | "muted";
}) {
  return (
    <div className="flex justify-between text-[13px]">
      <span className="text-ink-600">{label}</span>
      <span
        className={`font-semibold ${
          tone === "success" ? "text-success-700" : tone === "muted" ? "text-ink-500" : "text-ink-900"
        }`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </span>
    </div>
  );
}

export function OrderSummary({ s }: { s: CartSummary }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Row label="Subtotal" value={rupees(s.subtotal)} />
      {s.savings > 0 && (
        <Row label="You save" value={`−${rupees(s.savings)}`} tone="success" />
      )}
      {s.discount > 0 && (
        <Row label="Coupon discount" value={`−${rupees(s.discount)}`} tone="success" />
      )}
      <Row
        label="Delivery"
        value={s.delivery === 0 ? "FREE" : rupees(s.delivery)}
        tone={s.delivery === 0 ? "success" : undefined}
      />
    </div>
  );
}
