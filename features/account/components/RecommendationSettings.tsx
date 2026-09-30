"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { clearActivity, isPersonalizationOn, setPersonalization } from "@/lib/recent-activity";

/**
 * The switch and "clear history" for personalised homepage recommendations
 * (migration 092). Always sets this device; when signed in, also the account,
 * so the choice follows the customer to other devices.
 */
export function RecommendationSettings() {
  const [on, setOn] = useState<boolean | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const device = isPersonalizationOn();
    void (async () => {
      try {
        const res = await fetch("/api/account/personalization", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { enabled?: boolean };
          setSignedIn(true);
          setOn(device && data.enabled !== false);
          return;
        }
      } catch {}
      setOn(device);
    })();
  }, []);

  async function toggle(next: boolean) {
    setBusy(true);
    setMessage(null);
    setPersonalization(next);
    try {
      if (signedIn) {
        const res = await fetch("/api/account/personalization", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: next })
        });
        if (!res.ok) throw new Error();
      }
      setOn(next);
      setMessage(next ? "Personalised recommendations are on." : "Turned off. Your history is no longer used and this device's activity was cleared.");
    } catch {
      setMessage("Saved on this device, but your account setting couldn't be updated. Try again.");
      setOn(next);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    setMessage(null);
    clearActivity();
    try {
      if (signedIn) {
        const res = await fetch("/api/account/personalization", { method: "DELETE" });
        if (!res.ok) throw new Error();
      }
      setMessage("Your browsing history has been cleared.");
    } catch {
      setMessage("Cleared on this device, but your account history couldn't be cleared. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (on === null) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-5 text-sm text-ink-500 inline-flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" /> Loading your settings…
      </div>
    );
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-ink-900">Personalised recommendations</h2>
          <p className="text-[13px] text-ink-600 mt-1">
            {signedIn ? "For your account and this device." : "For this device. Sign in to set it for your account too."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Personalised recommendations"
          disabled={busy}
          onClick={() => void toggle(!on)}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 ${
            on ? "bg-success-600" : "bg-ink-300"
          }`}
        >
          <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
        </button>
      </div>

      <div className="mt-4 pt-4 border-t border-ink-100 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-600">Clear the product views, cart adds and searches used to pick products.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void clear()}
          className="h-9 px-4 rounded-md border border-ink-300 text-[13px] font-semibold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
        >
          Clear my history
        </button>
      </div>

      {message && <p className="mt-3 text-[13px] font-semibold text-ink-800" role="status">{message}</p>}
    </section>
  );
}
