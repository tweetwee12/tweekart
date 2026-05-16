import "server-only";
import Link from "next/link";
import { Star } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { getUserReview } from "@/features/reviews/server";
import { WriteReviewForm } from "./WriteReviewForm";

// Renders one of three states above the reviews list:
//   1) Not signed in → "Sign in to write a review" link.
//   2) Signed in, no existing review → the WriteReviewForm.
//   3) Signed in with an existing review → status pill + the user's own
//      review so they know it's been recorded.
export async function WriteReviewSection({
  productId,
  productSlug
}: {
  productId: string;
  productSlug: string;
}) {
  const userId = await getAuthUserId();

  if (!userId) {
    return (
      <div className="bg-white border border-ink-200 rounded-lg p-5 text-sm text-ink-700 flex items-center justify-between gap-3 flex-wrap">
        <span>
          <Star size={14} strokeWidth={2} className="inline text-warning-500 mr-1" />
          Bought this? <b>Tell other buyers what you think.</b>
        </span>
        <Link
          href={`/login?next=${encodeURIComponent(`/products/${productSlug}`)}`}
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
        >
          Sign in to review
        </Link>
      </div>
    );
  }

  const existing = await getUserReview(userId, productId);

  if (existing) {
    const statusCopy =
      existing.status === "approved"
        ? { label: "Published", tone: "bg-success-50 text-success-700" }
        : existing.status === "rejected"
        ? { label: "Rejected by moderators", tone: "bg-danger-50 text-danger-700" }
        : { label: "Awaiting moderation", tone: "bg-warning-50 text-warning-700" };

    return (
      <div className="bg-white border border-ink-200 rounded-lg p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-bold uppercase tracking-wider text-ink-600">Your review</span>
            <Stars value={existing.rating} />
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusCopy.tone}`}>
              {statusCopy.label}
            </span>
          </div>
          <span className="text-[12px] text-ink-500">
            {new Date(existing.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
          </span>
        </div>
        {existing.title && <div className="font-bold text-sm mt-2">{existing.title}</div>}
        {existing.body && <p className="text-sm text-ink-700 mt-1 whitespace-pre-line">{existing.body}</p>}
        <WriteReviewForm
          productSlug={productSlug}
          initialRating={existing.rating}
          initialTitle={existing.title ?? ""}
          initialBody={existing.body ?? ""}
          editMode
        />
      </div>
    );
  }

  return <WriteReviewForm productSlug={productSlug} />;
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
