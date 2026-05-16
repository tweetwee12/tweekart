"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { readGuestLines, clearGuestLines } from "@/features/cart/guestStore";

type Mode = "signin" | "signup";
type Method = "password" | "otp";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/";
  const initialMode: Mode = searchParams.get("mode") === "signup" ? "signup" : "signin";
  // Agent referral code: pre-filled from the share link (?ref=CODE) but the
  // buyer can also type or correct it on the form. Redeemed via /api/agent/redeem
  // after the session lands (PRD §14.5 / §14.7).
  const initialRef = searchParams.get("ref") ?? "";

  const [method, setMethod] = useState<Method>("password");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [refCode, setRefCode] = useState(initialRef);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // After a session exists, push any guest-cart lines into the DB cart.
  async function mergeGuestCart() {
    const guest = readGuestLines();
    if (guest.length === 0) return;
    try {
      await fetch("/api/cart/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: guest })
      });
      clearGuestLines();
    } catch {
      // Non-fatal — the cart can still be rebuilt from the DB.
    }
  }

  // Apply the agent referral if one was provided. Idempotent server-side —
  // a second call with the same code returns 'already_referred' and is ignored.
  async function redeemRefIfAny() {
    const code = refCode.trim();
    if (!code) return;
    try {
      await fetch("/api/agent/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code })
      });
    } catch {
      // Non-fatal — user is signed in either way; agent link can be added later.
    }
  }

  function showRefField(): boolean {
    // Show referral input whenever the user is creating an account, or when
    // a ref is already present in the URL (so they can see/edit it before
    // submitting).
    return mode === "signup" || method === "otp" || initialRef !== "";
  }

  async function onPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);

    const sb = supabaseBrowser();

    if (mode === "signup") {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) {
        setError(error.message);
        setPending(false);
        return;
      }
      if (!data.session) {
        setNotice(
          refCode.trim()
            ? `Check your email to confirm your account. Your referral code ${refCode.trim()} will be applied on first sign-in.`
            : "Check your email to confirm your account, then sign in."
        );
        setMode("signin");
        setPending(false);
        return;
      }
      await mergeGuestCart();
      await redeemRefIfAny();
      router.replace(next);
      router.refresh();
      return;
    }

    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setPending(false);
      return;
    }
    await mergeGuestCart();
    await redeemRefIfAny();
    router.replace(next);
    router.refresh();
  }

  async function sendOtp() {
    setError(null);
    setNotice(null);
    if (!email) {
      setError("Enter your email first.");
      return;
    }
    setPending(true);
    const sb = supabaseBrowser();
    const { error } = await sb.auth.signInWithOtp({
      email,
      // Allow OTP to create a new account on first verify — single flow for
      // both signup and signin.
      options: { shouldCreateUser: true }
    });
    setPending(false);
    if (error) {
      setError(error.message);
      return;
    }
    setOtpSent(true);
    setNotice(`We sent a 6-digit code to ${email}. Check spam if you don't see it.`);
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (otp.length < 6) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setPending(true);
    const sb = supabaseBrowser();
    const { error, data } = await sb.auth.verifyOtp({
      email,
      token: otp,
      type: "email"
    });
    setPending(false);
    if (error || !data.session) {
      setError(error?.message ?? "Couldn't verify that code. Try again or send a new one.");
      return;
    }
    await mergeGuestCart();
    await redeemRefIfAny();
    router.replace(next);
    router.refresh();
  }

  function resetMethodSwitch(next: Method) {
    setMethod(next);
    setError(null);
    setNotice(null);
    setOtp("");
    setOtpSent(false);
  }

  return (
    <main className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-[400px]">
        <Link href="/" className="block mx-auto w-fit mb-6" aria-label="Tweekart home">
          <Image
            src="/tweekart-logo.png"
            alt="Tweekart"
            width={934}
            height={190}
            priority
            className="h-10 w-auto"
          />
        </Link>

        <div className="bg-white border border-ink-200 rounded-xl p-6 shadow-sm">
          <h1 className="font-display font-extrabold text-xl mb-1">
            {method === "otp"
              ? otpSent
                ? "Enter your code"
                : "Sign in with email"
              : mode === "signin"
              ? "Sign in"
              : "Create your account"}
          </h1>
          <p className="text-sm text-ink-600 mb-4">
            {method === "otp"
              ? "Passwordless — we'll email you a 6-digit code."
              : mode === "signin"
              ? "Welcome back to Tweekart."
              : "Join Tweekart to check out and track orders."}
          </p>

          {/* Method toggle */}
          <div className="flex gap-1 p-1 bg-ink-100 rounded-md mb-4 text-[12px] font-bold">
            <button
              type="button"
              onClick={() => resetMethodSwitch("password")}
              className={`flex-1 h-8 rounded ${method === "password" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
            >
              Password
            </button>
            <button
              type="button"
              onClick={() => resetMethodSwitch("otp")}
              className={`flex-1 h-8 rounded ${method === "otp" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
            >
              Email code
            </button>
          </div>

          {error && (
            <div className="bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3 py-2 mb-4">
              {error}
            </div>
          )}
          {notice && (
            <div className="bg-success-50 border border-success-100 text-success-700 text-[13px] font-semibold rounded-md px-3 py-2 mb-4">
              {notice}
            </div>
          )}

          {method === "password" && (
            <form onSubmit={onPasswordSubmit} className="space-y-3.5">
              <div>
                <label className="text-[13px] font-semibold text-ink-700 block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  className="w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm outline-none focus:border-orange-500 transition-colors"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="text-[13px] font-semibold text-ink-700 block mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  className="w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm outline-none focus:border-orange-500 transition-colors"
                  placeholder="••••••••"
                />
              </div>

              {showRefField() && (
                <RefField value={refCode} onChange={setRefCode} />
              )}

              <button
                type="submit"
                disabled={pending}
                className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {pending ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
              </button>
            </form>
          )}

          {method === "otp" && !otpSent && (
            <form onSubmit={e => { e.preventDefault(); void sendOtp(); }} className="space-y-3.5">
              <div>
                <label className="text-[13px] font-semibold text-ink-700 block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  className="w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm outline-none focus:border-orange-500 transition-colors"
                  placeholder="you@example.com"
                />
              </div>

              {showRefField() && (
                <RefField value={refCode} onChange={setRefCode} />
              )}

              <button
                type="submit"
                disabled={pending}
                className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {pending ? "Sending…" : "Send 6-digit code"}
              </button>
            </form>
          )}

          {method === "otp" && otpSent && (
            <form onSubmit={verifyOtp} className="space-y-3.5">
              <div>
                <label className="text-[13px] font-semibold text-ink-700 block mb-1">6-digit code</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoComplete="one-time-code"
                  className="w-full h-12 px-3.5 rounded-md border border-ink-300 text-center text-2xl tracking-[0.4em] font-mono outline-none focus:border-orange-500 transition-colors"
                  placeholder="••••••"
                />
              </div>
              <button
                type="submit"
                disabled={pending || otp.length < 6}
                className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {pending ? "Verifying…" : "Verify and sign in"}
              </button>
              <button
                type="button"
                onClick={() => { setOtpSent(false); setOtp(""); setNotice(null); }}
                className="w-full text-[13px] text-orange-600 font-bold hover:text-orange-700"
              >
                Use a different email
              </button>
            </form>
          )}

          {method === "password" && (
            <div className="text-[13px] text-ink-600 mt-4 text-center">
              {mode === "signin" ? (
                <>
                  New to Tweekart?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-orange-600 font-bold hover:text-orange-700"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-orange-600 font-bold hover:text-orange-700"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

function RefField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-[13px] font-semibold text-ink-700 block mb-1">
        Agent referral code <span className="font-normal text-ink-500">(optional)</span>
      </label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        maxLength={32}
        className="w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm font-mono tracking-wider outline-none focus:border-orange-500 transition-colors"
        placeholder="TK-A1F4"
      />
      <p className="text-[11px] text-ink-500 mt-1">
        If an agent referred you, enter their code so they get credit.
      </p>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams() requires a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
