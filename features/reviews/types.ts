export type Review = {
  id: string;
  product_id: string;
  user_id: string;
  rating: 1 | 2 | 3 | 4 | 5;
  title: string | null;
  body: string | null;
  verified_purchase: boolean;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

export type ReviewDraft = {
  rating: number;
  title?: string;
  body?: string;
};

export function validateReviewDraft(d: Partial<ReviewDraft>): { ok: true; value: Required<ReviewDraft> & { rating: 1 | 2 | 3 | 4 | 5 } } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const rating = Math.floor(Number(d.rating ?? 0));
  if (rating < 1 || rating > 5) errors.rating = "Pick a rating from 1 to 5 stars";
  const title = (d.title ?? "").trim();
  const body = (d.body ?? "").trim();
  if (body.length > 2000) errors.body = "Keep under 2000 characters";
  if (title.length > 120) errors.title = "Keep under 120 characters";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      rating: rating as 1 | 2 | 3 | 4 | 5,
      title,
      body
    }
  };
}
