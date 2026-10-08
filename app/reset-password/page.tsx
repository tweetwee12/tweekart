"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PasswordInput } from "@/components/PasswordInput";

const inputClass =
  "w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm text-navy-800 outline-none focus:border-orange-500 transition-colors placeholder:text-ink-400";

/**
 * Step 2 of password recovery. The emailed link has already been exchanged
 * for a session by /auth/callback, so the visitor is signed in here and only
 * needs a new password. Without that session the link was used or expired.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "ready" | "no_session" | "done">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabaseBrowser()
      .auth.getUser()
      .then(({ data }) => setState(data.user ? "ready" : "no_session"));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // Same rule as sign-up (app/login).
    if (password.length < 6) return setError("Use at least 6 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setPending(true);
    const { error: err } = await supabaseBrowser().auth.updateUser({ password });
    setPending(false);
    if (err) {
      setError(/different from the old/i.test(err.message) ? "Choose a password different from your old one." : err.message);
      return;
    }
    setState("done");
    setTimeout(() => router.replace("/account"), 1500);
  }

  return (
    <main className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white border border-ink-200 rounded-xl p-6">
        <h1 className="font-display font-extrabold text-2xl tracking-tight text-navy-800">Set a new password</h1>
        {state === "checking" && <p className="mt-3 text-sm text-ink-500">One moment…</p>}
        {state === "no_session" && (
          <div className="mt-3 space-y-3 text-sm text-ink-600">
            <p>This reset link has already been used or has expired.</p>
            <Link href="/forgot-password" className="inline-block font-semibold text-orange-600 hover:text-orange-700">
              Send a new link
            </Link>
          </div>
        )}
        {state === "done" && (
          <p className="mt-3 text-sm font-semibold text-success-700">Password changed. Taking you to your account…</p>
        )}
        {state === "ready" && (
          <form onSubmit={submit} className="mt-3 space-y-4">
            <div>
              <label htmlFor="password" className="text-[13px] font-semibold text-ink-700 block mb-1">
                New password
              </label>
              <PasswordInput
                id="password"
                required
                minLength={6}
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="confirm" className="text-[13px] font-semibold text-ink-700 block mb-1">
                Confirm new password
              </label>
              <PasswordInput
                id="confirm"
                required
                minLength={6}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </div>
            {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
            <button
              type="submit"
              disabled={pending}
              className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {pending ? "Saving…" : "Save new password"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
