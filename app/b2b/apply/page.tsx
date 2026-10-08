"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Tags, Wallet, PackageCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PasswordInput } from "@/components/PasswordInput";

type Mode = "signup" | "signin";
type Method = "password" | "otp";

// Land on the wholesale storefront (not /b2b/dashboard, which just redirects to
// the account page) so a freshly-provisioned or returning buyer can start
// ordering immediately instead of staring at their account.
const PORTAL = "/b2b";
// Marks an in-flight Google sign-in as a B2B onboarding, so it survives the
// OAuth round-trip (mirrors the tk_ref pattern used by the seller flow).
const INTENT_KEY = "tk_b2b_intent";

function B2BAuthPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [method, setMethod] = useState<Method>("password");
  const [mode, setMode] = useState<Mode>("signup");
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

  // Provision the current session as a verified b2b_buyer, then enter the portal.
  async function completeB2B(): Promise<void> {
    const res = await fetch("/api/b2b/register", { method: "POST" });
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok: boolean;
      reason?: string;
      role?: string;
    };
    if (!data.ok) {
      setPending(false);
      setError(
        data.reason === "role_conflict"
          ? `This account is already registered as ${data.role}. Use a different email for a business account.`
          : data.reason === "suspended"
          ? "This account is suspended. Please contact support."
          : "Couldn't set up your business account. Please try again."
      );
      return;
    }
    router.replace(PORTAL);
    router.refresh();
  }

  // On return from Google OAuth we land back here with a live session and the
  // intent flag set — finish provisioning and forward to the portal.
  const oauthHandled = useRef(false);
  useEffect(() => {
    if (oauthHandled.current) return;
    oauthHandled.current = true;
    let intent: string | null = null;
    try {
      intent = window.localStorage.getItem(INTENT_KEY);
    } catch {
      intent = null;
    }
    if (intent !== "1") return;
    void supabaseBrowser()
      .auth.getSession()
      .then(({ data: { session } }) => {
        if (!session) return;
        try {
          window.localStorage.removeItem(INTENT_KEY);
        } catch {
          // ignore
        }
        setPending(true);
        void completeB2B();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signUpWithGoogle() {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      window.localStorage.setItem(INTENT_KEY, "1");
    } catch {
      // localStorage unavailable — OAuth still works, we just re-provision on
      // the next visit to this panel.
    }
    const sb = supabaseBrowser();
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/b2b/apply")}`;
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) {
      setError(error.message);
      setPending(false);
    }
    // On success the browser navigates to Google.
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
        // Email confirmation is required — they'll confirm, then sign in here
        // and get provisioned on that pass.
        setNotice("Check your email to confirm your account, then sign in to finish setup.");
        setMode("signin");
        setPending(false);
        return;
      }
      await completeB2B();
      return;
    }

    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setPending(false);
      return;
    }
    await completeB2B();
  }

  async function sendOtp() {
    setError(null);
    setNotice(null);
    if (!email) {
      setError("Enter your work email first.");
      return;
    }
    setPending(true);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true }
    });
    setPending(false);
    if (error) {
      setError(error.message);
      return;
    }
    setOtpSent(true);
    setNotice(`We sent a verification code to ${email}. Check spam if you don't see it.`);
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (otp.length < 6) {
      setError("Enter the verification code from the email.");
      return;
    }
    setPending(true);
    const { error, data } = await supabaseBrowser().auth.verifyOtp({
      email,
      token: otp,
      type: "email"
    });
    if (error || !data.session) {
      setPending(false);
      setError(error?.message ?? "Couldn't verify that code. Try again or send a new one.");
      return;
    }
    await completeB2B();
  }

  function switchMethod(next: Method) {
    setMethod(next);
    setError(null);
    setNotice(null);
    setOtp("");
    setOtpSent(false);
  }

  const heading =
    method === "otp"
      ? otpSent
        ? "Enter your code"
        : "Business sign-in with email"
      : mode === "signup"
      ? "Create your business account"
      : "Business sign in";

  const subheading =
    mode === "signup"
      ? "Instant wholesale pricing, credit terms, and bulk ordering — no application needed."
      : "Welcome back to Tweekart Business.";

  const inputClass =
    "w-full h-11 px-3.5 rounded-md border border-ink-300 text-sm text-navy-800 outline-none focus:border-orange-500 transition-colors placeholder:text-ink-400";

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <aside className="hidden lg:flex lg:flex-col lg:justify-between bg-navy-800 text-white px-12 xl:px-16 py-14">
        <Link
          href="/"
          aria-label="Tweekart home"
          className="inline-flex w-fit items-center rounded-lg bg-white px-4 py-2.5 shadow-sm"
        >
          <Image src="/tweekart-logo.png" alt="Tweekart" width={934} height={190} priority className="h-7 w-auto" />
        </Link>

        <div className="max-w-[440px]">
          <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--tk-orange-300)]">
            Tweekart Business
          </p>
          <h2 className="font-display font-extrabold text-[40px] leading-[1.1] tracking-[-0.02em] mt-4">
            Wholesale electronics, sourced at scale.
          </h2>
          <p className="text-[15px] leading-relaxed text-white/70 mt-4">
            Create a business account and start ordering in bulk today.
          </p>
          <div className="mt-7 h-0.5 w-12 rounded-full bg-orange-500" />

          <ul className="mt-7 space-y-4">
            {[
              { Icon: Tags, text: "Tiered wholesale pricing on every product." },
              { Icon: Wallet, text: "Credit terms and GST invoicing." },
              { Icon: PackageCheck, text: "Bulk order tooling and fast reorders." }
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

        <p className="text-[12px] text-white/45">© {new Date().getFullYear()} Tweekart. All rights reserved.</p>
      </aside>

      {/* Form panel */}
      <section className="flex items-center justify-center min-h-screen lg:min-h-0 px-6 py-12 lg:py-0 bg-[var(--bg-page)] lg:bg-white">
        <div className="w-full max-w-[400px] tk-animate-in">
          <Link href="/" className="lg:hidden block mx-auto w-fit mb-8" aria-label="Tweekart home">
            <Image src="/tweekart-logo.png" alt="Tweekart" width={934} height={190} priority className="h-9 w-auto" />
          </Link>

          <div className="bg-white border border-ink-200 rounded-xl p-6 shadow-sm lg:border-0 lg:shadow-none lg:bg-transparent lg:p-0">
            <div className="inline-flex items-center gap-1.5 rounded-pill bg-orange-50 text-orange-700 text-[11px] font-bold uppercase tracking-wide px-2.5 py-1 mb-3">
              <Building2 size={13} strokeWidth={2} /> Business
            </div>
            <h1 className="font-display font-extrabold text-2xl tracking-[-0.01em] mb-1">{heading}</h1>
            <p className="text-sm text-ink-600 mb-6">{subheading}</p>

            <button
              type="button"
              onClick={() => void signUpWithGoogle()}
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

            <div className="flex items-center gap-3 my-5">
              <div className="h-px flex-1 bg-ink-200" />
              <span className="text-[12px] text-ink-500 font-semibold">or</span>
              <div className="h-px flex-1 bg-ink-200" />
            </div>

            <div className="flex gap-1 p-1 bg-ink-100 rounded-md mb-5 text-[12px] font-bold">
              <button
                type="button"
                onClick={() => switchMethod("password")}
                className={`flex-1 h-8 rounded transition-colors ${method === "password" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => switchMethod("otp")}
                className={`flex-1 h-8 rounded transition-colors ${method === "otp" ? "bg-white text-navy-800 shadow-sm" : "text-ink-600"}`}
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
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Work email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
                    placeholder="you@company.com"
                  />
                </div>
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Password</label>
                  <PasswordInput
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    className={inputClass}
                    placeholder="••••••••"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pending}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Please wait…" : mode === "signup" ? "Create business account" : "Sign in"}
                </button>
              </form>
            )}

            {method === "otp" && !otpSent && (
              <form onSubmit={(e) => { e.preventDefault(); void sendOtp(); }} className="space-y-3.5">
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Work email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={inputClass}
                    placeholder="you@company.com"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pending}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Sending…" : "Send verification code"}
                </button>
              </form>
            )}

            {method === "otp" && otpSent && (
              <form onSubmit={verifyOtp} className="space-y-3.5">
                <div>
                  <label className="text-[13px] font-semibold text-ink-700 block mb-1">Verification code</label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={10}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    autoComplete="one-time-code"
                    className="w-full h-12 px-3.5 rounded-md border border-ink-300 text-center text-2xl tracking-[0.4em] font-mono text-navy-800 outline-none focus:border-orange-500 transition-colors"
                    placeholder="Code from email"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pending || otp.length < 6}
                  className="w-full h-12 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,transform] duration-150"
                >
                  {pending ? "Verifying…" : "Verify and continue"}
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
              <div className="text-[13px] text-ink-600 mt-5 text-center">
                {mode === "signup" ? (
                  <>
                    Already have a business account?{" "}
                    <button
                      type="button"
                      onClick={() => { setMode("signin"); setError(null); setNotice(null); }}
                      className="text-orange-600 font-bold hover:text-orange-700"
                    >
                      Sign in
                    </button>
                  </>
                ) : (
                  <>
                    New to Tweekart Business?{" "}
                    <button
                      type="button"
                      onClick={() => { setMode("signup"); setError(null); setNotice(null); }}
                      className="text-orange-600 font-bold hover:text-orange-700"
                    >
                      Create an account
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <p className="text-[12px] text-ink-500 text-center mt-6 leading-relaxed">
            Shopping for yourself?{" "}
            <Link href="/login" className="text-orange-600 font-bold hover:text-orange-700">
              Personal login
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export default function B2BApplyPage() {
  return (
    <Suspense fallback={null}>
      <B2BAuthPanel />
    </Suspense>
  );
}
