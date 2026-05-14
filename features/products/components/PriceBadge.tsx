import { rupees } from "@/lib/format";

const SIZES = {
  sm: { price: "text-base", strike: "text-xs", disc: "text-[11px]" },
  md: { price: "text-[22px]", strike: "text-sm", disc: "text-xs" },
  lg: { price: "text-3xl", strike: "text-base", disc: "text-sm" },
  xl: { price: "text-[44px] leading-none", strike: "text-lg", disc: "text-sm" }
} as const;

export function PriceBadge({
  price,
  mrp,
  discountPct,
  size = "md"
}: {
  price: number;
  mrp: number;
  discountPct: number | null;
  size?: keyof typeof SIZES;
}) {
  const s = SIZES[size];
  const showStrike = mrp > price;
  return (
    <span className="inline-flex items-baseline gap-2" style={{ fontVariantNumeric: "tabular-nums" }}>
      <span className={`font-display font-extrabold text-success-600 tracking-tight ${s.price}`}>
        {rupees(price)}
      </span>
      {showStrike && (
        <span className={`text-ink-400 line-through font-medium ${s.strike}`}>{rupees(mrp)}</span>
      )}
      {discountPct != null && discountPct > 0 && (
        <span className={`text-danger-500 font-bold ${s.disc}`}>−{discountPct}%</span>
      )}
    </span>
  );
}
