"use client";
import { Star } from "lucide-react";

export function StarRating({
  value,
  onChange,
  size = 18,
  readOnly = false
}: {
  value: number;
  onChange?: (n: number) => void;
  size?: number;
  readOnly?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-0.5" role={readOnly ? "img" : "radiogroup"} aria-label={`Rating: ${value} of 5`}>
      {[1, 2, 3, 4, 5].map(n => {
        const active = n <= Math.round(value);
        return (
          <button
            key={n}
            type="button"
            onClick={() => !readOnly && onChange?.(n)}
            disabled={readOnly}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            className={`${readOnly ? "cursor-default" : "cursor-pointer hover:scale-110 transition-transform"}`}
          >
            <Star
              size={size}
              strokeWidth={1.5}
              className={active ? "text-warning-500 fill-warning-500" : "text-ink-300"}
            />
          </button>
        );
      })}
    </div>
  );
}
