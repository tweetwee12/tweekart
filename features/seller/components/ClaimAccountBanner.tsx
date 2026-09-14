"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";

// Shown to sellers who signed up with password/email-OTP (no "google"
// identity linked yet) — see requireSeller()'s hasGoogleIdentity check.
export function ClaimAccountBanner() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function claim() {
    setPending(true);
    setError(null);
    const sb = supabaseBrowser();
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/seller/dashboard")}`;
    const { error } = await sb.auth.linkIdentity({
      provider: "google",
      options: { redirectTo }
    });
    // On success the browser navigates to Google — nothing more to do here.
    if (error) {
      setError(error.message);
      setPending(false);
    }
  }

  return (
    <div className="print:hidden border border-warning-500/30 bg-warning-50 text-warning-700 px-4 py-3 rounded-md mb-5 flex flex-wrap gap-3 items-start justify-between">
      <div className="flex gap-3 items-start">
        <ShieldCheck size={20} strokeWidth={1.75} className="shrink-0 mt-0.5" />
        <div>
          <div className="font-bold text-sm">Claim your account with Google</div>
          <p className="text-[13px] mt-1 text-ink-700">
            Link your Google account so you can always sign back in, even if you lose access to your password or email.
          </p>
          {error && <p className="text-[12px] mt-1.5 font-semibold">{error}</p>}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void claim()}
        disabled={pending}
        className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 shrink-0"
      >
        {pending ? "Redirecting…" : "Claim with Google"}
      </button>
    </div>
  );
}
