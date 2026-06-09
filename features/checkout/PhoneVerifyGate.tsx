"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";

// Inline WhatsApp-OTP gate for one address phone. Calls send/verify and reports
// success up so AddressStep can unlock "Continue to payment". The parent only
// renders this when the selected address is NOT yet verified.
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

  async function send() {
    setPending(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/checkout/phone/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setError(
        data.reason === "throttled"
          ? "Too many attempts. Try again in a little while."
          : data.reason === "invalid_phone"
          ? "That phone number does not look valid."
          : "Could not send the code. Please try again."
      );
      return;
    }
    setSent(true);
    setNotice(`We sent a 6-digit code on WhatsApp to ${phone}.`);
  }

  async function verify() {
    if (code.length < 6) {
      setError("Enter the 6-digit code.");
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch("/api/checkout/phone/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setError(
        data.reason === "expired"
          ? "That code expired. Send a new one."
          : data.reason === "too_many_attempts"
          ? "Too many wrong tries. Send a new code."
          : data.reason === "no_challenge"
          ? "Send a code first."
          : "That code is incorrect. Try again."
      );
      return;
    }
    onVerified();
  }

  return (
    <div className="mt-3 rounded-md border border-orange-200 bg-orange-50 p-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck size={18} strokeWidth={1.75} className="text-orange-600 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-navy-800">
            Verify your delivery number on WhatsApp to continue.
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
              {pending ? "Sending…" : "Send code on WhatsApp"}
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
        </div>
      </div>
    </div>
  );
}
