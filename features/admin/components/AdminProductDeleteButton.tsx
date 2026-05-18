"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

export function AdminProductDeleteButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (!window.confirm(`Hide "${name}" from buyers? You can re-enable visibility from the edit page.`)) return;
    setError(null);
    const res = await fetch(`/api/admin/products/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!data?.ok) {
      setError("Couldn't delete. Try again.");
      return;
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={handleDelete}
        disabled={pending}
        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-danger-700 hover:bg-danger-50 disabled:opacity-50"
      >
        <Trash2 size={13} strokeWidth={1.75} /> Delete
      </button>
      {error && <span className="text-[11px] text-danger-700 font-semibold">{error}</span>}
    </div>
  );
}
