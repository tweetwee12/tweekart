"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { GstIdentity } from "@/lib/gst/types";

/**
 * GSTIN entry with government-backed ownership verification.
 *
 * The verification is GSTN's own taxpayer OTP handshake, which is the only
 * mechanism that proves a GSTIN belongs to the person typing it — the public
 * lookup answers for any GSTIN, including one read off somebody else's
 * invoice. The price of that proof is a step the seller has to take on
 * gst.gov.in first, so the modal is a three-step wizard rather than a single
 * code box:
 *
 *   1. Confirm the business we found, and switch on Manage API Access.
 *   2. Give the GST portal username (never the password — we neither need nor
 *      accept it).
 *   3. Enter the OTP GSTN sends to the mobile and email on the registration.
 *
 * Once verified the field locks. One GSTIN per account is the rule, and it is
 * enforced in the database, not here — this just stops a seller wasting time
 * on an edit that would be refused.
 */

export type GstVerificationSummary = {
  gstin: string;
  legal_name: string | null;
  trade_name: string | null;
  principal_address: string | null;
  gstn_status: string | null;
  verified_at: string;
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function GstVerifyField({
  value,
  onChange,
  hasError,
  verification,
  onVerified,
  optional = false
}: {
  value: string;
  onChange: (v: string) => void;
  hasError: boolean;
  /** Already-verified GSTIN for this account, from the server. */
  verification: GstVerificationSummary | null;
  onVerified: (v: GstVerificationSummary) => void;
  /** Marks the label "(optional)" — the seller application, since GSTIN became optional. */
  optional?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const verified = verification?.gstin === value.trim().toUpperCase() ? verification : null;
  // A different GSTIN is already locked in: the field is theirs no longer.
  const lockedToOther = verification && verification.gstin !== value.trim().toUpperCase() ? verification : null;
  // The label lives here rather than in the parent form's <Field> wrapper: this
  // control is a composite (input + button + status line), and <Field> clones a
  // generated id onto a single child. Without an explicit binding the input has
  // no accessible name — screen readers announce a bare textbox, and tests can
  // only reach it by DOM position.
  const inputId = useId();

  return (
    <div>
      <label htmlFor={inputId} className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
        GST number
        {optional && <span className="normal-case tracking-normal font-semibold text-ink-500"> (optional)</span>}
      </label>
      <div className="flex gap-2 mt-1">
        <input
          id={inputId}
          value={value}
          onChange={e => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          maxLength={15}
          placeholder="22AAAAA0000A1Z5"
          readOnly={!!verification}
          aria-describedby={`${inputId}-status`}
          className={`h-10 flex-1 min-w-0 px-3 rounded-md border text-sm font-mono tracking-wider outline-none focus:border-orange-500 ${
            hasError ? "border-danger-500" : verified ? "border-success-500" : "border-ink-200"
          } ${verification ? "bg-ink-100 text-ink-700" : ""}`}
        />
        {verified ? (
          <span className="h-10 shrink-0 inline-flex items-center gap-1.5 px-3 rounded-md bg-success-50 text-success-700 text-[13px] font-bold">
            <CheckIcon />
            Verified
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={!GSTIN_RE.test(value.trim().toUpperCase()) || !!lockedToOther}
            className="h-10 shrink-0 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange enabled:hover:bg-orange-600 disabled:opacity-40"
          >
            Verify GST
          </button>
        )}
      </div>

      <div id={`${inputId}-status`} className="mt-1">
        {verified ? (
          <p className="text-[12px] text-ink-600">
            {verified.legal_name ?? "Verified with the GST department"}
            {verified.trade_name && verified.trade_name !== verified.legal_name ? ` · ${verified.trade_name}` : ""}
          </p>
        ) : lockedToOther ? (
          <p className="text-[12px] text-danger-700 font-semibold">
            This account is already verified against {lockedToOther.gstin}. A business can hold only one GSTIN here
            &mdash; contact support to change it.
          </p>
        ) : (
          <p className="text-[12px] text-ink-500">
            Enter your GSTIN, then verify it with the OTP the GST department sends you.
          </p>
        )}
      </div>

      {open && (
        <GstVerifyModal
          gstin={value.trim().toUpperCase()}
          onClose={() => setOpen(false)}
          onVerified={v => {
            onVerified(v);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

type Step = "intro" | "username" | "otp";

/**
 * Exported because an already-approved seller reaches this from their account
 * page with a GSTIN already on record — there is no field for them to fill, so
 * they get the modal on its own rather than through GstVerifyField.
 */
export function GstVerifyModal({
  gstin,
  onClose,
  onVerified
}: {
  gstin: string;
  onClose: () => void;
  onVerified: (v: GstVerificationSummary) => void;
}) {
  const [step, setStep] = useState<Step>("intro");
  const [identity, setIdentity] = useState<GstIdentity | null>(null);
  const [lookingUp, setLookingUp] = useState(true);
  const [username, setUsername] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const firstField = useRef<HTMLInputElement>(null);

  // Preview the business behind the GSTIN. Purely informational — a failure
  // here changes nothing about whether they can verify, so it never blocks.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/seller/gst/lookup?gstin=${encodeURIComponent(gstin)}`)
      .then(r => r.json())
      .then((res: { ok: boolean; identity?: GstIdentity | null }) => {
        if (!cancelled) setIdentity(res.ok ? (res.identity ?? null) : null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLookingUp(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gstin]);

  useEffect(() => {
    const t = setTimeout(() => firstField.current?.focus(), 40);
    return () => clearTimeout(t);
  }, [step]);

  // GSTN rate-limits OTP requests per username, so the resend is gated rather
  // than left as a button people hammer into a lockout.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sendOtp = useCallback(async () => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/seller/gst/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gstin, username: username.trim() })
      });
      const data = (await res.json()) as { ok: boolean; reason?: string };
      if (!data.ok) {
        setError(messageFor(data.reason));
        return;
      }
      setStep("otp");
      setOtp("");
      setResendIn(45);
    } catch {
      setError(messageFor("upstream_error"));
    } finally {
      setPending(false);
    }
  }, [gstin, username]);

  const confirm = useCallback(async () => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/seller/gst/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: otp.trim() })
      });
      const data = (await res.json()) as { ok: boolean; reason?: string; verification?: GstVerificationSummary };
      if (!data.ok || !data.verification) {
        setError(messageFor(data.reason));
        // A spent handshake cannot be retried with another code — send them
        // back to request a fresh OTP instead of leaving a dead box focused.
        if (data.reason === "session_expired" || data.reason === "no_session" || data.reason === "otp_expired") {
          setStep("username");
        }
        return;
      }
      onVerified(data.verification);
    } catch {
      setError(messageFor("upstream_error"));
    } finally {
      setPending(false);
    }
  }, [otp, onVerified]);

  return (
    <div
      className="fixed inset-0 z-[120] bg-[rgba(14,33,49,0.55)] flex items-center justify-center px-4 py-6 overflow-y-auto"
      role="dialog"
      aria-modal
      aria-labelledby="gst-modal-title"
    >
      <div className="bg-white rounded-xl shadow-pop w-full max-w-md p-5 my-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="gst-modal-title" className="font-display font-extrabold text-lg">
              Verify GST number
            </h3>
            <p className="text-[13px] text-ink-500 font-mono tracking-wider mt-0.5">{gstin}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 shrink-0 rounded-md text-ink-500 hover:bg-ink-100"
          >
            &times;
          </button>
        </div>

        <StepDots step={step} />

        {step === "intro" && (
          <div className="mt-4">
            {lookingUp ? (
              <p className="text-sm text-ink-500">Looking up this GSTIN&hellip;</p>
            ) : identity ? (
              <div className="rounded-md border border-ink-200 bg-[var(--bg-page)] p-3">
                <p className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
                  From the GST department
                </p>
                <p className="text-sm font-semibold text-ink-900 mt-1.5">{identity.legal_name ?? gstin}</p>
                {identity.trade_name && identity.trade_name !== identity.legal_name && (
                  <p className="text-[13px] text-ink-600">{identity.trade_name}</p>
                )}
                <p className="text-[12px] text-ink-500 mt-1.5">
                  {[identity.status, identity.taxpayer_type, identity.constitution].filter(Boolean).join(" · ")}
                </p>
                {identity.principal_address && (
                  <p className="text-[12px] text-ink-500 mt-1">{identity.principal_address}</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-600">
                We couldn&apos;t preview this GSTIN, but you can still verify it below.
              </p>
            )}

            {identity?.status && identity.status.toLowerCase() !== "active" && (
              <p className="mt-3 rounded-md bg-warning-50 border border-warning-500 text-warning-700 text-[13px] p-2.5 font-semibold">
                The GST department lists this registration as {identity.status}. You can still verify it, but our team
                may ask about it during review.
              </p>
            )}

            <div className="mt-4 rounded-md border border-orange-100 bg-orange-50 p-3">
              <p className="text-[13px] font-bold text-ink-900">One thing to do first</p>
              <p className="text-[13px] text-ink-700 mt-1 leading-relaxed">
                The GST department only sends a verification OTP if API access is switched on for your GSTIN. On{" "}
                <a
                  href="https://services.gst.gov.in/services/login"
                  target="_blank"
                  rel="noreferrer"
                  className="text-orange-600 font-semibold hover:underline"
                >
                  gst.gov.in
                </a>
                , go to <strong>My Profile &rarr; Manage API Access</strong>, set it to <strong>Yes</strong>, and pick a
                duration of 30 days.
              </p>
            </div>

            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setStep("username")}
                className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange hover:bg-orange-600"
              >
                Done, next
              </button>
            </div>
          </div>
        )}

        {step === "username" && (
          <div className="mt-4">
            <label
              htmlFor="gst-username"
              className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block"
            >
              GST portal username
            </label>
            <input
              id="gst-username"
              ref={firstField}
              value={username}
              onChange={e => {
                setUsername(e.target.value.trim());
                setError(null);
              }}
              maxLength={15}
              autoComplete="off"
              placeholder="The username you log in to gst.gov.in with"
              className="w-full h-10 px-3 mt-1 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
            />
            <p className="text-[12px] text-ink-500 mt-1.5">
              Your username only. We never ask for your GST password, and we can&apos;t see or file your returns
              &mdash; the OTP proves the registration is yours and nothing more.
            </p>

            {error && <p className="text-danger-700 text-[13px] font-semibold mt-3">{error}</p>}

            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setStep("intro")}
                disabled={pending}
                className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
              >
                Back
              </button>
              <button
                type="button"
                onClick={sendOtp}
                disabled={pending || username.trim().length < 8}
                className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange enabled:hover:bg-orange-600 disabled:opacity-40"
              >
                {pending ? "Sending…" : "Send OTP"}
              </button>
            </div>
          </div>
        )}

        {step === "otp" && (
          <div className="mt-4">
            <p className="text-[13px] text-ink-700 leading-relaxed">
              The GST department has sent a one-time password to the mobile number and email registered against this
              GSTIN.
            </p>
            <label htmlFor="gst-otp" className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block mt-4">
              Enter OTP
            </label>
            <input
              id="gst-otp"
              ref={firstField}
              value={otp}
              onChange={e => {
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 8));
                setError(null);
              }}
              onKeyDown={e => {
                if (e.key === "Enter" && otp.trim().length >= 6 && !pending) confirm();
              }}
              inputMode="numeric"
              // Lets iOS and Android offer the code straight from the SMS
              // rather than making the seller switch apps to copy it.
              autoComplete="one-time-code"
              placeholder="······"
              className="w-full h-12 px-3 mt-1 rounded-md border border-ink-200 text-center text-lg font-mono tracking-[0.5em] outline-none focus:border-orange-500"
            />

            {error && <p className="text-danger-700 text-[13px] font-semibold mt-3">{error}</p>}

            <div className="flex items-center justify-between gap-2 mt-4">
              <button
                type="button"
                onClick={sendOtp}
                disabled={pending || resendIn > 0}
                className="text-[13px] font-semibold text-orange-600 disabled:text-ink-400 hover:underline disabled:no-underline"
              >
                {resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, "0")}` : "Resend OTP"}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={pending}
                  className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirm}
                  disabled={pending || otp.trim().length < 6}
                  className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold shadow-orange enabled:hover:bg-orange-600 disabled:opacity-40"
                >
                  {pending ? "Verifying…" : "Verify"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StepDots({ step }: { step: Step }) {
  const steps: Step[] = ["intro", "username", "otp"];
  const index = steps.indexOf(step);
  return (
    <div className="flex items-center gap-1.5 mt-3" aria-hidden>
      {steps.map((s, i) => (
        <span
          key={s}
          className={`h-1 rounded-pill transition-all duration-200 ${
            i <= index ? "bg-orange-500 w-6" : "bg-ink-200 w-3"
          }`}
        />
      ))}
      <span className="text-[11px] text-ink-500 ml-1.5">Step {index + 1} of 3</span>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M3 8.5l3.2 3.2L13 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Failure reasons, in words that tell the seller what to do next.
 *
 * Deliberately specific about the two that are not their fault — a GSTIN
 * already claimed by another account, and API access being off — because both
 * look identical to "wrong details" from the seller's side and would otherwise
 * send them round the loop again.
 */
function messageFor(reason: string | undefined): string {
  switch (reason) {
    case "api_access_disabled":
      return "The GST portal says API access is off for this GSTIN. Sign in to gst.gov.in, set My Profile → Manage API Access to Yes, then try again.";
    case "unknown_username":
      return "The GST portal doesn't recognise that username for this GSTIN. Check it against your gst.gov.in login.";
    case "invalid_username":
      return "Enter the username you sign in to gst.gov.in with (8–15 characters, no spaces).";
    case "invalid_otp":
      return "That OTP is incorrect. Check the message and try again.";
    case "otp_expired":
    case "session_expired":
      return "That OTP has expired. Request a new one.";
    case "no_session":
      return "This verification timed out. Request a new OTP to start again.";
    case "too_many_attempts":
      return "Too many incorrect attempts. Request a new OTP to start again.";
    case "rate_limited":
      return "The GST portal is limiting OTP requests for this account. Wait a few minutes before trying again.";
    case "already_verified":
      return "This account has already verified a different GSTIN. A business can hold only one GSTIN here — contact support if it needs to change.";
    case "gstin_taken":
      return "This GSTIN is already registered to another Tweekart seller account. Contact support if that isn't right.";
    case "invalid_gstin":
      return "That doesn't look like a valid 15-character GSTIN.";
    case "not_configured":
      return "GST verification isn't available right now. Please try again shortly.";
    default:
      return "Couldn't reach the GST department just now. Please try again in a moment.";
  }
}
