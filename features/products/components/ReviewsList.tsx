import "server-only";
import { Star, BadgeCheck } from "lucide-react";
import { listReviews } from "@/features/reviews/server";

export async function ReviewsList({ productId }: { productId: string }) {
  const reviews = await listReviews(productId, 20);

  if (reviews.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-lg p-6 text-sm text-ink-600">
        No reviews yet. Be the first to review this product.
      </div>
    );
  }

  return (
    <ul className="bg-white border border-ink-200 rounded-lg divide-y divide-ink-100">
      {reviews.map(r => (
        <li key={r.id} className="p-5">
          <header className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Stars value={r.rating} />
              {r.title && <span className="font-bold text-sm">{r.title}</span>}
            </div>
            <div className="flex items-center gap-2">
              {r.verified_purchase && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-success-700 bg-success-50 px-2 py-0.5 rounded-pill">
                  <BadgeCheck size={12} strokeWidth={2} /> Verified purchase
                </span>
              )}
              <span className="text-[12px] text-ink-500">
                {new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </span>
            </div>
          </header>
          {r.body?.trim() ? (
            <p className="text-[14px] text-ink-700 mt-2 leading-relaxed whitespace-pre-line">{r.body}</p>
          ) : (
            !r.title && <p className="text-[12px] text-ink-500 mt-1.5">Rating only — no written review.</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map(n => (
        <Star
          key={n}
          size={14}
          strokeWidth={1.5}
          className={n <= value ? "fill-warning-500 text-warning-500" : "text-ink-300"}
        />
      ))}
    </span>
  );
}
