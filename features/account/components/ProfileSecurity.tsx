"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PasswordInput } from "@/components/PasswordInput";

const input = "w-full h-10 px-3 rounded-md border border-ink-300 text-sm";
const card = "bg-white border border-ink-200 rounded-xl p-5 space-y-3";
const button = "h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50";

/**
 * Profile & security. Everything here goes through Supabase Auth as the
 * signed-in user, so the rules are Supabase's: a new email only takes effect
 * once the confirmation link sent to it is opened, and a password change
 * needs the current session.
 */
export function ProfileSecurity({ name: initialName, email }: { name: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const say = (key: string, ok: boolean, text: string) => setMsg(m => ({ ...m, [key]: { ok, text } }));

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 2) return say("name", false, "Enter your name.");
    setBusy("name");
    const { error } = await supabaseBrowser().auth.updateUser({ data: { full_name: n } });
    setBusy(null);
    if (error) return say("name", false, error.message);
    say("name", true, "Name saved.");
    router.refresh();
  }

  async function changeEmail(e: React.FormEvent) {
    e.preventDefault();
    const next = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) return say("email", false, "Enter a valid email address.");
    if (next === email.toLowerCase()) return say("email", false, "That's already your email.");
    setBusy("email");
    const { error } = await supabaseBrowser().auth.updateUser(
      { email: next },
      { emailRedirectTo: `${window.location.origin}/auth/callback?next=/account/profile` }
    );
    setBusy(null);
    if (error) return say("email", false, error.message);
    setNewEmail("");
    say("email", true, `We've sent a confirmation link to ${next}. Your email changes only after you open it — until then, keep signing in with ${email}.`);
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) return say("password", false, "Use at least 6 characters.");
    if (password !== confirm) return say("password", false, "The two passwords don't match.");
    setBusy("password");
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setBusy(null);
    if (error) {
      return say(
        "password",
        false,
        /reauth|recent/i.test(error.message)
          ? "For your security, please use “Forgot password” on the sign-in page to set a new one."
          : /different from the old/i.test(error.message)
            ? "Choose a password different from your current one."
            : error.message
      );
    }
    setPassword("");
    setConfirm("");
    say("password", true, "Password changed.");
  }

  async function signOutEverywhere() {
    if (!window.confirm("Sign out of Tweekart on every device, including this one?")) return;
    setBusy("global");
    await supabaseBrowser().auth.signOut({ scope: "global" });
    router.replace("/login");
  }

  const note = (key: string) =>
    msg[key] && <p className={`text-[13px] font-semibold ${msg[key].ok ? "text-success-700" : "text-danger-700"}`}>{msg[key].text}</p>;

  return (
    <div className="space-y-5">
      <form onSubmit={saveName} className={card}>
        <h2 className="font-display font-extrabold text-base">Your name</h2>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} autoComplete="name" className={input} aria-label="Your name" />
        {note("name")}
        <button type="submit" disabled={busy !== null} className={button}>{busy === "name" ? "Saving…" : "Save name"}</button>
      </form>

      <form onSubmit={changeEmail} className={card}>
        <h2 className="font-display font-extrabold text-base">Email</h2>
        <p className="text-sm text-ink-600">
          Signed in as <b>{email}</b>. To change it, enter the new address — we&apos;ll email it a link to confirm.
        </p>
        <input
          type="email"
          value={newEmail}
          onChange={e => setNewEmail(e.target.value)}
          placeholder="new@example.com"
          autoComplete="email"
          className={input}
          aria-label="New email"
        />
        {note("email")}
        <button type="submit" disabled={busy !== null || !newEmail} className={button}>{busy === "email" ? "Sending…" : "Change email"}</button>
      </form>

      <form onSubmit={changePassword} className={card}>
        <h2 className="font-display font-extrabold text-base">Password</h2>
        <PasswordInput value={password} onChange={e => setPassword(e.target.value)} placeholder="New password" autoComplete="new-password" className={input} aria-label="New password" />
        <PasswordInput value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Confirm new password" autoComplete="new-password" className={input} aria-label="Confirm new password" />
        {note("password")}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy !== null || !password} className={button}>{busy === "password" ? "Saving…" : "Change password"}</button>
          <Link href="/forgot-password" className="text-[13px] font-semibold text-ink-600 hover:text-ink-900">Forgot your current password?</Link>
        </div>
      </form>

      <section className={card}>
        <h2 className="font-display font-extrabold text-base">Devices</h2>
        <p className="text-sm text-ink-600">
          Lost a phone, or signed in on a shared computer? Sign out everywhere, then sign back in here.
        </p>
        <button
          type="button"
          onClick={signOutEverywhere}
          disabled={busy !== null}
          className="h-10 px-4 rounded-md border border-danger-500 text-danger-700 text-sm font-bold hover:bg-danger-50 disabled:opacity-50"
        >
          Sign out of all devices
        </button>
      </section>
    </div>
  );
}
