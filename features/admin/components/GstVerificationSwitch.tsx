"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

// "Require GST verification" for new seller applications (migration 087).
// On = an applicant must prove their GSTIN with GSTN's OTP. Off = the GSTIN is
// still required and checked against the PAN, but not proved, and the
// application arrives marked "GST not verified".
export function GstVerificationSwitch({ required }: { required: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(required);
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
        body: JSON.stringify({ require_gst_verification: next })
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
            Require GST verification for new sellers {pending && <span className="text-ink-500 font-semibold">· Saving…</span>}
          </span>
          <span className="block text-[12px] text-ink-500 mt-0.5 max-w-2xl">
            {value
              ? "On: applicants must verify their GSTIN with the OTP the GST department sends before they can apply."
              : "Off: applicants enter a GSTIN (checked for format and against their PAN) without the OTP. Their application is marked “GST not verified” below — check the GSTIN yourself before approving."}
          </span>
        </span>
      </label>
      {error && <p className="text-[13px] font-semibold text-danger-700 mt-2">{error}</p>}
    </section>
  );
}
