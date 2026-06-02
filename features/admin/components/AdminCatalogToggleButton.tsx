"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, BookmarkMinus } from "lucide-react";

export function AdminCatalogToggleButton({
  id,
  isTemplate,
  approved
}: {
  id: string;
  isTemplate: boolean;
  approved: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Only approved products can be promoted; an existing template can always be removed.
  if (!approved && !isTemplate) return null;

  async function toggle() {
    setError(null);
    const res = await fetch(`/api/admin/products/${id}/catalog`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on: !isTemplate })
    });
    const data = await res.json().catch(() => ({}));
    if (!data?.ok) {
      setError(data?.reason === "not_approved" ? "Approve first" : "Couldn't update");
      return;
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
      >
        {isTemplate ? (
          <>
            <BookmarkMinus size={13} strokeWidth={1.75} /> Remove from catalog
          </>
        ) : (
          <>
            <BookmarkPlus size={13} strokeWidth={1.75} /> Add to catalog
          </>
        )}
      </button>
      {error && <span className="text-[11px] text-danger-700 font-semibold">{error}</span>}
    </div>
  );
}
