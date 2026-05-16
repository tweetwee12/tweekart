"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star, Loader2, Pencil } from "lucide-react";

const ERROR_COPY: Record<string, string> = {
  not_authenticated: "Please sign in to write a review.",
  not_found:         "This product no longer exists.",
  unavailable:       "Reviews are closed for this product.",
  bad_request:       "Missing required fields."
};

export function WriteReviewForm({
  productSlug,
  initialRating = 0,
  initialTitle = "",
  initialBody = "",
  editMode = false
}: {
  productSlug: string;
  initialRating?: number;
  initialTitle?: string;
  initialBody?: string;
  editMode?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(!editMode);
  const [rating, setRating] = useState(initialRating);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Edit mode: when collapsed, render a compact "Edit your review" button.
  if (editMode && !open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold text-orange-600 hover:text-orange-700"
      >
        <Pencil size={13} strokeWidth={2} />
        Edit your review
      </button>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (rating < 1) {
      setError("Pick a rating from 1 to 5 stars.");
      return;
    }
    setSubmitting(true);
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_slug: productSlug, rating, title, body })
    });
    const data = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok || !data.ok) {
      if (data.errors) {
        setFieldErrors(data.errors);
      } else {
        setError(ERROR_COPY[data.reason] ?? "Couldn't submit. Try again.");
      }
      return;
    }
    startTransition(() => router.refresh());
    if (editMode) setOpen(false);
  }

  return (
    <form onSubmit={submit} className={editMode ? "mt-4 pt-4 border-t border-ink-100 space-y-3" : "bg-white border border-ink-200 rounded-lg p-5 space-y-3"}>
      {!editMode && (
        <h3 className="font-display font-extrabold text-base">Write a review</h3>
      )}

      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Your rating</span>
        <div
          className="mt-1 flex items-center gap-1"
          onMouseLeave={() => setHoverRating(0)}
        >
          {[1, 2, 3, 4, 5].map(n => {
            const filled = (hoverRating || rating) >= n;
            return (
              <button
                key={n}
                type="button"
                onMouseEnter={() => setHoverRating(n)}
                onClick={() => setRating(n)}
                aria-label={`${n} star${n === 1 ? "" : "s"}`}
                className="p-0.5"
              >
                <Star
                  size={28}
                  strokeWidth={1.5}
                  className={filled ? "fill-warning-500 text-warning-500" : "text-ink-300 hover:text-warning-500"}
                />
              </button>
            );
          })}
        </div>
        {fieldErrors.rating && <p className="text-[12px] text-danger-700 font-semibold mt-1">{fieldErrors.rating}</p>}
      </div>

      <label className="block">
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Title <span className="font-normal text-ink-500">(optional)</span>
        </span>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          maxLength={120}
          placeholder="One-liner summary"
          className="mt-1 w-full h-10 px-3 rounded-md border border-ink-200 text-sm focus:outline-none focus:border-orange-400"
        />
        {fieldErrors.title && <p className="text-[12px] text-danger-700 font-semibold mt-1">{fieldErrors.title}</p>}
      </label>

      <label className="block">
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Your review <span className="font-normal text-ink-500">(optional)</span>
        </span>
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          maxLength={2000}
          rows={4}
          placeholder="What worked, what didn't, who it's for."
          className="mt-1 w-full rounded-md border border-ink-200 p-3 text-sm focus:outline-none focus:border-orange-400"
        />
        {fieldErrors.body && <p className="text-[12px] text-danger-700 font-semibold mt-1">{fieldErrors.body}</p>}
      </label>

      {error && (
        <div className="text-[13px] text-danger-700 font-semibold bg-danger-50 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <p className="text-[12px] text-ink-500">
        Verified buyers go live instantly. Others are reviewed by moderators first.
      </p>

      <div className="flex justify-end gap-2">
        {editMode && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || isPending || rating < 1}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
        >
          {(submitting || isPending) && <Loader2 size={14} className="animate-spin" />}
          {editMode ? "Update review" : "Submit review"}
        </button>
      </div>
    </form>
  );
}
