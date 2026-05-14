"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { readGuestLines, clearGuestLines } from "@/features/cart/guestStore";

type Mode = "signin" | "signup";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/";

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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

  async function onSubmit(e: React.FormEvent) {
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
      // Email confirmation ON → no session yet; OFF → session is live.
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
            {mode === "signin" ? "Sign in" : "Create your account"}
          </h1>
          <p className="text-sm text-ink-600 mb-5">
            {mode === "signin"
              ? "Welcome back to Tweekart."
              : "Join Tweekart to check out and track orders."}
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

          <form onSubmit={onSubmit} className="space-y-3.5">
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
