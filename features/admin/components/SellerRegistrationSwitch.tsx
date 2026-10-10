"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

// "Allow new seller registration" (migration 100). Off = nobody new can apply
// to sell; sellers who already have an account still log in as usual.
export function SellerRegistrationSwitch({ open }: { open: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(open);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setError(null);
    setPending(true);
    setValue(next);
    try {
      const res = await fetch("/api/admin/sellers/signup-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allow_seller_registration: next })
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setValue(!next);
      setError("Couldn't save the setting. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl px-5 py-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value}
          disabled={pending}
          onChange={e => toggle(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-[var(--tk-orange-500)]"
        />
        <span>
          <span className="block font-bold text-sm">
            Allow new seller registration {pending && <span className="text-ink-500 font-semibold">· Saving…</span>}
          </span>
          <span className="block text-[12px] text-ink-500 mt-0.5 max-w-2xl">
            {value
              ? "On: anyone can sign up with their email and apply to become a seller."
              : "Off: new sellers can't register — the Become a seller page says registration is closed. Existing sellers still log in and sell as usual, and pending applications can still be approved."}
          </span>
        </span>
      </label>
      {error && <p className="text-[13px] font-semibold text-danger-700 mt-2">{error}</p>}
    </section>
  );
}
