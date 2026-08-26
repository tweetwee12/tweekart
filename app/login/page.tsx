"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { BadgeCheck, Truck, ShieldCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { resolvePostLoginDest } from "@/lib/auth-redirect";
import { readGuestLines, clearGuestLines } from "@/features/cart/guestStore";

type Mode = "signin" | "signup";
type Method = "password" | "otp";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/";
  const initialMode: Mode = searchParams.get("mode") === "signup" ? "signup" : "signin";
  const initialMethod: Method = searchParams.get("method") === "otp" ? "otp" : "password";

  const [method, setMethod] = useState<Method>(initialMethod);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [showOtpPopup, setShowOtpPopup] = useState(false);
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
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setPending(false);
      return;
    }
    await mergeGuestCart();
    router.replace(await resolvePostLoginDest(next));
    router.refresh();
  }

  // Signup always requires OTP-verifying the email — creates the account with
  // a real password, then sends a 6-digit code the popup below collects
  // before the account is actually usable. Reuses the same OTP send/verify
  // primitives as the sign-in "Email code" tab.
  async function onCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    setPending(true);
    const sb = supabaseBrowser();
    const { error: signUpError } = await sb.auth.signUp({ email, password });
    if (signUpError) {
      setError(signUpError.message);
      setPending(false);
      return;
    }
    const { error: otpError } = await sb.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }
    });
    setPending(false);
    if (otpError) {
      setError(otpError.message);
      return;
    }
    setNotice(`We sent a 6-digit code to ${email}. Check spam if you don't see it.`);
    setShowOtpPopup(true);
  }

  async function verifySignupOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (otp.length < 6) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setPending(true);
    const sb = supabaseBrowser();
    const { error, data } = await sb.auth.verifyOtp({ email, token: otp, type: "email" });
    setPending(false);
    if (error || !data.session) {
      setError(error?.message ?? "Couldn't verify that code. Try again or resend.");
      return;
    }
    setShowOtpPopup(false);
    await mergeGuestCart();
    router.replace(await resolvePostLoginDest(next));
    router.refresh();
  }

  async function resendSignupOtp() {
    setError(null);
    setPending(true);
    const sb = supabaseBrowser();
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    setPending(false);
    if (error) {
      setError(error.message);
      return;
    }
    setNotice(`Sent a new code to ${email}.`);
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
    router.replace(await resolvePostLoginDest(next));
    router.refresh();
  }

  function resetMethodSwitch(nextMethod: Method) {
    setMethod(nextMethod);
    setError(null);
    setNotice(null);
    setOtp("");
    setOtpSent(false);
  }

  const heading =
    mode === "signup"
      ? "Create your account"
      : method === "otp"
      ? otpSent
        ? "Enter your code"
        : "Sign in with email"
      : "Sign in";

  const subheading =
    mode === "signup"
      ? "Join Tweekart to check out and track orders."
      : method === "otp"
      ? "Passwordless — we'll email you a 6-digit code."
      : "Welcome back to Tweekart.";

  const inputClass =
    "w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm text-navy-800 outline-none focus:border-orange-500 transition-colors placeholder:text-ink-400";

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      {/* ---- Brand panel (desktop) — solid navy, the allowed brand surface ---- */}
      <aside className="hidden lg:flex lg:flex-col lg:justify-between bg-navy-800 text-white px-12 xl:px-16 py-14">
        <Link
          href="/"
          aria-label="Tweekart home"
          className="inline-flex w-fit items-center rounded-lg bg-white px-4 py-2.5 shadow-sm"
        >
          <Image
            src="/tweekart-logo.png"
            alt="Tweekart"
            width={934}
            height={190}
            priority
            className="h-7 w-auto"
          />
        </Link>

        <div className="max-w-[440px]">
          <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--tk-orange-300)]">
            India&apos;s refurbished marketplace
          </p>
          <h2 className="font-display font-extrabold text-[40px] leading-[1.1] tracking-[-0.02em] mt-4">
            Refurbished electronics. Tested, certified, delivered.
          </h2>
          <p className="text-[15px] leading-relaxed text-white/70 mt-4">
            Save up to 60% on phones, laptops, and audio across India.
          </p>
          <div className="mt-7 h-0.5 w-12 rounded-full bg-orange-500" />

          <ul className="mt-7 space-y-4">
            {[
              { Icon: BadgeCheck, text: "Tested and certified, with warranty." },
              { Icon: Truck, text: "Free delivery and easy 7-day returns." },
              { Icon: ShieldCheck, text: "Secure checkout — Razorpay or cash on delivery." }
            ].map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="grid place-items-center w-8 h-8 rounded-md bg-white/[0.06] text-[var(--tk-orange-300)] shrink-0">
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="text-[14px] text-white/80">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[12px] text-white/45">
          © {new Date().getFullYear()} Tweekart. All rights reserved.
        </p>
      </aside>

      {/* ---- Form panel ---- */}
      <section className="flex items-center justify-center min-h-screen lg:min-h-0 px-6 py-12 lg:py-0 bg-[var(--bg-page)] lg:bg-white">
        <div className="w-full max-w-[400px] tk-animate-in">
          {/* Logo — mobile only (desktop carries it on the brand panel) */}
          <Link href="/" className="lg:hidden block mx-auto w-fit mb-8" aria-label="Tweekart home">
            <Image
              src="/tweekart-logo.png"
              alt="Tweekart"
              width={934}
              height={190}
              priority
              className="h-9 w-auto"
            />
          </Link>

          {/* The card chrome shows on mobile (white card on grey page); on
              desktop the form sits bare on the white panel. */}
          <div className="bg-white border border-ink-200 rounded-xl p-6 shadow-sm lg:border-0 lg:shadow-none lg:bg-transparent lg:p-0">
            <h1 className="font-display font-extrabold text-2xl tracking-[-0.01em] mb-1">
              {heading}
            </h1>
            <p className="text-sm text-ink-600 mb-6">{subheading}</p>

            {/* Google OAuth — works for every role; panel access is still gated
                by the user's user_profiles role after sign-in. */}
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={pending}
              className="w-full h-11 rounded-md border border-ink-300 bg-white text-navy-800 font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-ink-50 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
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
            <div className="flex items-center gap-3 my-5">
              <div className="h-px flex-1 bg-ink-200" />
              <span className="text-[12px] text-ink-500 font-semibold">or</span>
              <div className="h-px flex-1 bg-ink-200" />
            </div>

            {/* Method toggle — sign-in only; signup is always password + OTP verification, no tabs */}
            {mode === "signin" && (
              <div className="flex gap-1 p-1 bg-ink-100 rounded-md mb-5 text-[12px] font-bold">
                <button
                  type="button"
                  onClick={() => resetMethodSwitch("password")}
                  className={`flex-1 h-8 rounded transition-colors ${method === "password" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
                >
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => resetMethodSwitch("otp")}
                  className={`flex-1 h-8 rounded transition-colors ${method === "otp" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
                >
                  Email code
                </button>
              </div>
            )}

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

            {mode === "signin" && method === "password" && (
              <form onSubmit={onPasswordSubmit} className="space-y-3.5">
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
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
                    autoComplete="current-password"
                    className={inputClass}
                    placeholder="••••••••"
                  />
                </div>

                <button
                  type="submit"
                  disabled={pending}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Please wait…" : "Sign in"}
                </button>
              </form>
            )}

            {mode === "signup" && (
              <form onSubmit={onCreateAccount} className="space-y-3.5">
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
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
                    autoComplete="new-password"
                    className={inputClass}
                    placeholder="••••••••"
                  />
                </div>
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Confirm password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    className={inputClass}
                    placeholder="••••••••"
                  />
                </div>

                <button
                  type="submit"
                  disabled={pending}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Please wait…" : "Create my account"}
                </button>
              </form>
            )}

            {mode === "signin" && method === "otp" && !otpSent && (
              <form onSubmit={(e) => { e.preventDefault(); void sendOtp(); }} className="space-y-3.5">
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
                    placeholder="you@example.com"
                  />
                </div>

                <button
                  type="submit"
                  disabled={pending}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Sending…" : "Send 6-digit code"}
                </button>
              </form>
            )}

            {mode === "signin" && method === "otp" && otpSent && (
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
                    className="w-full h-12 px-3.5 rounded-md border border-ink-300 text-center text-2xl tracking-[0.4em] font-mono text-navy-800 outline-none focus:border-orange-500 transition-colors"
                    placeholder="••••••"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pending || otp.length < 6}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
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

            {(mode === "signup" || method === "password") && (
              <div className="text-[13px] text-ink-600 mt-5 text-center">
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

          {showOtpPopup && (
            <div className="fixed inset-0 z-50 bg-navy-900/50 flex items-center justify-center px-4">
              <div className="bg-white rounded-xl shadow-lg w-full max-w-[380px] p-6">
                <h2 className="font-display font-extrabold text-xl tracking-[-0.01em] mb-1">Verify your email</h2>
                <p className="text-sm text-ink-600 mb-5">
                  Enter the 6-digit code we sent to <b className="text-ink-900">{email}</b>.
                </p>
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
                <form onSubmit={verifySignupOtp} className="space-y-3.5">
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    autoComplete="one-time-code"
                    autoFocus
                    className="w-full h-12 px-3.5 rounded-md border border-ink-300 text-center text-2xl tracking-[0.4em] font-mono text-navy-800 outline-none focus:border-orange-500 transition-colors"
                    placeholder="••••••"
                  />
                  <button
                    type="submit"
                    disabled={pending || otp.length < 6}
                    className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                  >
                    {pending ? "Verifying…" : "Verify and continue"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void resendSignupOtp()}
                    disabled={pending}
                    className="w-full text-[13px] text-orange-600 font-bold hover:text-orange-700 disabled:opacity-50"
                  >
                    Resend code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowOtpPopup(false);
                      setOtp("");
                      setError(null);
                      setNotice(null);
                    }}
                    className="w-full text-[13px] text-ink-500 font-semibold hover:text-ink-700"
                  >
                    Cancel
                  </button>
                </form>
              </div>
            </div>
          )}

          <p className="text-[12px] text-ink-500 text-center mt-6 leading-relaxed">
            By continuing you agree to Tweekart&apos;s terms and privacy policy.
          </p>
        </div>
      </section>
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
