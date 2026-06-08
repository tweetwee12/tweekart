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

  const [method, setMethod] = useState<Method>("password");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "oauth"
      ? "Google sign-in didn't complete. Please try again."
      : null
  );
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

  async function signInWithGoogle() {
    setError(null);
    setNotice(null);
    setPending(true);
    const sb = supabaseBrowser();
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo }
    });
    // On success the browser navigates to Google — nothing more to do here.
    if (error) {
      setError(error.message);
      setPending(false);
    }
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
        setNotice("Check your email to confirm your account, then sign in.");
        setMode("signin");
        setPending(false);
        return;
      }
      await mergeGuestCart();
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

          {/* Google OAuth — works for every role; panel access is still gated
              by the user's user_profiles role after sign-in. */}
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={pending}
            className="w-full h-11 rounded-md border border-ink-300 bg-white text-navy-800 font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-ink-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4" />
              <path d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853" />
              <path d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" fill="#FBBC05" />
              <path d="M9 3.583c1.321 0 2.508.454 3.44 1.345l2.582-2.581C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.583 9 3.583z" fill="#EA4335" />
            </svg>
            Continue with Google
          </button>

          {/* Divider */}
          <div className="flex items-center gap-3 my-4">
            <div className="h-px flex-1 bg-ink-200" />
            <span className="text-[12px] text-ink-500 font-semibold">or</span>
            <div className="h-px flex-1 bg-ink-200" />
          </div>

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

export default function LoginPage() {
  // useSearchParams() requires a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
