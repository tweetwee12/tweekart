"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function CatalogActiveButton({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function toggle() {
    setPending(true);
    const res = await fetch(`/api/admin/catalog/${id}/active`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !active })
    });
    setPending(false);
    if ((await res.json()).ok) router.refresh();
  }
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      className="inline-flex items-center h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
    >
      {pending ? "…" : active ? "Retire" : "Restore"}
    </button>
  );
}
