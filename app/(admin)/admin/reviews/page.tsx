import Link from "next/link";
import { listAdminReviews } from "@/features/admin/server";
import { ReviewsModerationList } from "@/features/admin/components/ReviewsModerationList";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: "pending" | "approved" | "rejected" | "all"; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" }
];

export default async function AdminReviewsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = (sp.status as "pending" | "approved" | "rejected" | "all") ?? "pending";
  const reviews = await listAdminReviews(status);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Reviews</h1>
        <p className="text-sm text-ink-600 mt-1">
          Approve product reviews to make them visible to buyers, or reject abusive / spam content.
          Every decision is audit-logged.
        </p>
      </header>

      <nav className="flex gap-1 border-b border-ink-200">
        {TABS.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/reviews?status=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <ReviewsModerationList reviews={reviews} />
    </div>
  );
}
