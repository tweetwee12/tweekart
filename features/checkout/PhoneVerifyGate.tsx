"use client";
import { useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { RecaptchaVerifier, signInWithPhoneNumber, signOut, type ConfirmationResult } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";
import { normalizeIndianPhone } from "@/lib/phone";

// Inline SMS-OTP gate for one address phone, backed by Firebase Phone Auth.
// Firebase sends the 6-digit code and checks it on the client; on success we
// hand the Firebase ID token to /api/checkout/phone/verify, which records the
// number server-side. Parent only renders this when the address is NOT verified.
export function PhoneVerifyGate({
  phone,
  onVerified
}: {
  phone: string;
  onVerified: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const verifierRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaRef = useRef<HTMLDivElement | null>(null);

  function resetVerifier() {
    try {
      verifierRef.current?.clear();
    } catch {
      // ignore — clearing a spent verifier can throw
    }
    verifierRef.current = null;
  }

  // Invisible reCAPTCHA, required by Firebase Phone Auth to deter abuse.
  function getVerifier(): RecaptchaVerifier {
    if (!verifierRef.current) {
      verifierRef.current = new RecaptchaVerifier(firebaseAuth(), recaptchaRef.current as HTMLElement, {
        size: "invisible"
      });
    }
    return verifierRef.current;
  }

  async function send() {
    setError(null);
    setNotice(null);
    const e164 = normalizeIndianPhone(phone);
    if (!e164) {
      setError("That phone number does not look valid.");
      return;
    }
    setPending(true);
    // An invisible reCAPTCHA token is single-use: a verifier left over from a
    // prior send is already spent, so reuse would make this call fail. Clear it
    // first so every send (including "Resend") gets a fresh challenge.
    resetVerifier();
    try {
      confirmationRef.current = await signInWithPhoneNumber(firebaseAuth(), e164, getVerifier());
      setSent(true);
      setNotice(`We sent a 6-digit code via SMS to ${phone}.`);
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "unknown";
      setError(`Could not send the code. [${code}]`);
    } finally {
      setPending(false);
    }
  }

  async function verify() {
    if (code.length < 6) {
      setError("Enter the 6-digit code.");
      return;
    }
    if (!confirmationRef.current) {
      setError("Send a code first.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const cred = await confirmationRef.current.confirm(code);
      const idToken = await cred.user.getIdToken();
      // We only used Firebase to verify the number; drop the Firebase session.
      void signOut(firebaseAuth()).catch(() => {});

      const res = await fetch("/api/checkout/phone/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken, phone })
      });
      const data = await res.json();
      if (!data.ok) {
        setError(
          data.reason === "phone_mismatch"
            ? "The verified number doesn't match this address phone."
            : data.reason === "invalid_phone"
            ? "That phone number does not look valid."
            : "Could not verify. Please try again."
        );
        return;
      }
      onVerified();
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "unknown";
      setError(`That code is incorrect. [${code}]`);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-3 rounded-md border border-orange-200 bg-orange-50 p-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck size={18} strokeWidth={1.75} className="text-orange-600 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-navy-800">
            Verify your delivery number to continue.
          </p>

          {error && <p className="text-[12px] font-semibold text-danger-700 mt-2">{error}</p>}
          {notice && <p className="text-[12px] font-semibold text-success-700 mt-2">{notice}</p>}

          {!sent ? (
            <button
              type="button"
              onClick={() => void send()}
              disabled={pending}
              className="mt-2.5 h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 hover:bg-orange-600"
            >
              {pending ? "Sending…" : "Send code via SMS"}
            </button>
          ) : (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit code"
                className="h-10 w-36 px-3 rounded-md border border-ink-300 text-sm tracking-[0.2em] font-mono outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => void verify()}
                disabled={pending || code.length < 6}
                className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 hover:bg-orange-600"
              >
                {pending ? "Verifying…" : "Verify"}
              </button>
              <button
                type="button"
                onClick={() => void send()}
                disabled={pending}
                className="text-[12px] font-bold text-orange-600 hover:text-orange-700 disabled:opacity-50"
              >
                Resend
              </button>
            </div>
          )}

          {/* Invisible reCAPTCHA mounts here. */}
          <div ref={recaptchaRef} />
        </div>
      </div>
    </div>
  );
}
