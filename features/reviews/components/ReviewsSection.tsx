"use client";
import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { StarRating } from "./StarRating";
import { validateReviewDraft, type Review } from "../types";

export function ReviewsSection({
  productSlug,
  ratingAvg,
  ratingCount,
  isAuth
}: {
  productSlug: string;
  ratingAvg: number;
  ratingCount: number;
  isAuth: boolean;
}) {
  const [items, setItems] = useState<Review[] | null>(null);
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverMsg, setServerMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productSlug]);

  async function load() {
    const r = await fetch(`/api/products/${productSlug}/reviews`, { cache: "no-store" });
    const data = await r.json();
    setItems(data.items ?? []);
  }

  async function submit() {
    setErrors({});
    setServerMsg(null);
    const v = validateReviewDraft({ rating, title, body });
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setPending(true);
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_slug: productSlug, ...v.value })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      if (data.reason === "not_authenticated") setServerMsg("Sign in to leave a review.");
      else setServerMsg("Couldn't submit. Try again.");
      return;
    }
    setServerMsg("Thanks — your review is in. Verified purchases publish instantly; others go through quick moderation.");
    setRating(0);
    setTitle("");
    setBody("");
    void load();
  }

  return (
    <section className="space-y-4">
      <div className="bg-white border border-ink-200 rounded-lg p-5 flex flex-col md:flex-row gap-5 md:items-center">
        <div>
          <div
            className="font-display font-extrabold text-4xl text-navy-800"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {ratingAvg.toFixed(1)}
          </div>
          <StarRating value={ratingAvg} readOnly />
          <div className="text-[12px] text-ink-500 mt-1">
            Based on {ratingCount.toLocaleString("en-IN")} ratings
          </div>
        </div>

        <div className="flex-1 border-t md:border-t-0 md:border-l border-ink-100 md:pl-5 pt-4 md:pt-0">
          <h3 className="font-display font-extrabold text-base mb-2">Write a review</h3>
          {!isAuth ? (
            <p className="text-sm text-ink-600">Sign in to share your experience.</p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <StarRating value={rating} onChange={setRating} size={22} />
                {errors.rating && <span className="text-danger-700 text-xs font-semibold">{errors.rating}</span>}
              </div>
              <input
                value={title}
                onChange={e => setTitle(e.target.value)}
                maxLength={120}
                placeholder="Summary (optional)"
                className="w-full mt-3 h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
              />
              <textarea
                value={body}
                onChange={e => setBody(e.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="What did you think of the product? (optional)"
                className="w-full mt-2 px-3 py-2 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
              />
              {errors.body && <p className="text-danger-700 text-xs font-semibold mt-1">{errors.body}</p>}
              <div className="flex items-center justify-between mt-2">
                <p className="text-[12px] text-ink-500">
                  Verified purchases publish instantly. Other reviews queue for moderation.
                </p>
                <button
                  type="button"
                  onClick={submit}
                  disabled={pending}
                  className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold disabled:opacity-50 hover:bg-orange-600"
                >
                  {pending ? "Submitting…" : "Submit review"}
                </button>
              </div>
              {serverMsg && <p className="text-[13px] text-success-700 mt-2 font-semibold">{serverMsg}</p>}
            </>
          )}
        </div>
      </div>

      <div className="bg-white border border-ink-200 rounded-lg overflow-hidden">
        {items === null ? (
          <div className="p-6 text-sm text-ink-500">Loading reviews…</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-sm text-ink-500">No reviews yet. Be the first.</div>
        ) : (
          <ul className="divide-y divide-ink-100">
            {items.map(r => (
              <li key={r.id} className="p-5">
                <div className="flex items-center gap-2">
                  <StarRating value={r.rating} readOnly size={14} />
                  {r.verified_purchase && (
                    <span className="inline-flex items-center gap-1 bg-success-50 text-success-700 text-[10px] font-bold px-1.5 py-0.5 rounded">
                      <BadgeCheck size={11} strokeWidth={1.75} /> VERIFIED
                    </span>
                  )}
                  <span className="text-[12px] text-ink-500 ml-auto">
                    {new Date(r.created_at).toLocaleDateString("en-IN")}
                  </span>
                </div>
                {r.title && <h4 className="font-display font-bold text-sm mt-2">{r.title}</h4>}
                {r.body && <p className="text-[13px] text-ink-700 mt-1 whitespace-pre-line">{r.body}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
