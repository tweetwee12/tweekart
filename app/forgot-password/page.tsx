"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

const inputClass =
  "w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm text-navy-800 outline-none focus:border-orange-500 transition-colors placeholder:text-ink-400";

/**
 * Step 1 of password recovery: Supabase emails a reset link. The link comes
 * back through /auth/callback (which exchanges its code for a session) and
 * lands on /reset-password, where the new password is set.
 *
 * The confirmation never says whether the address has an account, so this
 * page cannot be used to find out who shops here.
 */
function ForgotPasswordForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { error: err } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`
    });
    setPending(false);
    // Rate limits are the one failure worth showing; anything else would leak
    // whether the address exists.
    if (err && /rate|too many|seconds/i.test(err.message)) {
      setError("Too many attempts. Please wait a minute and try again.");
      return;
    }
    setSent(true);
  }

  return (
    <main className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white border border-ink-200 rounded-xl p-6">
        <h1 className="font-display font-extrabold text-2xl tracking-tight text-navy-800">Reset your password</h1>
        {sent ? (
          <div className="mt-3 space-y-3 text-sm text-ink-600">
            <p>
              If an account exists for <span className="font-semibold text-ink-900">{email.trim()}</span>, we&apos;ve
              emailed it a link to set a new password. The link works once and expires after an hour.
            </p>
            <p>Didn&apos;t get it? Check your spam folder, or try again in a minute.</p>
            <Link href="/login" className="inline-block font-semibold text-orange-600 hover:text-orange-700">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-3 space-y-4">
            <p className="text-sm text-ink-600">Enter the email you sign in with and we&apos;ll send you a reset link.</p>
            <div>
              <label htmlFor="email" className="text-[13px] font-semibold text-ink-700 block mb-1">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                autoComplete="email"
                className={inputClass}
                placeholder="you@example.com"
              />
            </div>
            {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
            <button
              type="submit"
              disabled={pending}
              className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {pending ? "Sending…" : "Send reset link"}
            </button>
            <p className="text-center text-[13px]">
              <Link href="/login" className="font-semibold text-ink-600 hover:text-ink-900">
                Back to sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}

export default function ForgotPasswordPage() {
  // useSearchParams() requires a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
