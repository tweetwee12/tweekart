"use client";
import { cloneElement, isValidElement, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SELLER_AGREEMENT_UPDATED, SELLER_AGREEMENT_VERSION } from "@/lib/policies";
import { checkAlternatePhone } from "@/lib/phone";
import { GstVerifyField, type GstVerificationSummary } from "@/components/GstVerifyField";
import { GstRegisterStatus, gstRegisterBlockingError, useGstRegisterCheck } from "@/components/GstRegisterStatus";
import { ENROLMENT_HOW_TO, isValidEnrolmentId, normalizeEnrolmentId } from "@/lib/gst/enrolment";
import { isPickupRefused, usePickupCheck, PickupPincodeVerdict } from "@/components/PickupPincodeCheck";
import { StateFromPincode } from "@/components/StateFromPincode";

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
// PAN: AAAAA9999A. Kept in sync with PAN_RE in features/seller/server.ts,
// which re-validates on submit.
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function SellerApplyForm({
  verification,
  gstVerificationRequired = true
}: {
  verification: GstVerificationSummary | null;
  /** The admin switch of migration 087. Off: a GSTIN is typed, not proved. */
  gstVerificationRequired?: boolean;
}) {
  const router = useRouter();
  // Verification is proof held against the ACCOUNT, not the form, so a GSTIN
  // proved on an earlier visit arrives already verified and the field opens
  // locked. `verified` only ever moves forward, never back: nothing in this
  // form can un-prove a GSTIN.
  const [verified, setVerified] = useState<GstVerificationSummary | null>(verification);
  const [draft, setDraft] = useState({
    business_name: verification?.legal_name ?? "",
    contact_phone: "",
    alternate_phone: "",
    contact_email: "",
    gst_number: verification?.gstin ?? "",
    // Only when there is no GSTIN (Notification 37/2023, migration 102).
    gst_enrolment_id: "",
    pan_number: "",
    line1: "",
    city: "",
    district: "",
    state: "",
    pincode: "",
    reason: "",
    agreement_accepted: false
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [pincodeLookup, setPincodeLookup] = useState<"idle" | "loading" | "done" | "not_found">("idle");
  // Whether Ekart will collect from the pincode they typed. A courier that
  // will not come to the door makes the whole application moot, so this is
  // settled here rather than discovered at their first order.
  const pickupCheck = usePickupCheck(draft.pincode);
  // With OTP verification off, the GSTIN is a plain field — so the GST register
  // (migration 101) is what tells the applicant, as they type, whether it is a
  // live registration and whose. The OTP modal does its own preview, so the
  // lookup only runs for the plain field.
  const plainGstField = !(gstVerificationRequired || verified);
  const register = useGstRegisterCheck(plainGstField ? draft.gst_number : "");

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  // Auto-fill city + district from the pincode (India-wide lookup). The state
  // is StateFromPincode's job: it locks it to the pincode's, never typed.
  useEffect(() => {
    if (!/^[1-9][0-9]{5}$/.test(draft.pincode)) {
      setPincodeLookup("idle");
      return;
    }
    let cancelled = false;
    setPincodeLookup("loading");
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/pincode?pincode=${draft.pincode}`);
        const data = await res.json();
        if (cancelled) return;
        if (data.ok) {
          setDraft(d => ({ ...d, city: data.city, district: data.district }));
          setErrors(e => ({ ...e, city: "", district: "" }));
          setPincodeLookup("done");
        } else {
          setPincodeLookup("not_found");
        }
      } catch {
        if (!cancelled) setPincodeLookup("not_found");
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft.pincode]);

  // A GSTIN carries its holder's PAN at characters 3-12, so a complete GSTIN
  // fills the PAN in for the seller. Only ever fills a blank field — a PAN
  // they typed themselves stands, and submit() flags any mismatch.
  useEffect(() => {
    const gst = draft.gst_number.trim().toUpperCase();
    if (!GSTIN_RE.test(gst)) return;
    // Bail before touching either piece of state when the seller has already
    // typed a PAN. Both the fill and the error-clear have to hang off this
    // one condition: clearing the error unconditionally wiped a standing
    // "doesn't match the GSTIN" warning on every keystroke that left a valid
    // GSTIN behind, so editing one mismatching GSTIN into another made the
    // form look clean until they submitted again.
    //
    // draft.pan_number is deliberately not a dependency: it would re-fire the
    // moment the seller clears the box to retype it, refilling under cursor.
    if (draft.pan_number.trim()) return;
    setDraft(d => ({ ...d, pan_number: gst.slice(2, 12) }));
    setErrors(e => (e.pan_number ? { ...e, pan_number: "" } : e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.gst_number]);

  async function submit() {
    const next: Record<string, string> = {};
    if (!draft.business_name.trim()) next.business_name = "Required";
    if (!draft.contact_phone.trim()) next.contact_phone = "Required";
    const alt = checkAlternatePhone(draft.alternate_phone, draft.contact_phone);
    if (!alt.ok) next.alternate_phone = alt.error;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contact_email.trim())) next.contact_email = "Enter a valid email";
    const gst = draft.gst_number.trim().toUpperCase();
    const pan = draft.pan_number.trim().toUpperCase();
    // GSTIN is optional (2026-10-05). One that is typed must be valid, and
    // proved unless an admin has switched that off. The server re-checks both —
    // this is only so they are not told about it after a round trip.
    const enrolment = normalizeEnrolmentId(draft.gst_enrolment_id);
    if (!gst) {
      // No GSTIN: GST law needs the portal's enrolment number instead.
      if (!enrolment) next.gst_enrolment_id = "Required when you don't have a GSTIN";
      else if (!isValidEnrolmentId(enrolment)) next.gst_enrolment_id = "Enter it exactly as the GST portal shows it (letters and digits)";
    } else if (!GSTIN_RE.test(gst)) next.gst_number = "Enter a valid 15-character GSTIN";
    else if (gstVerificationRequired && verified?.gstin !== gst) {
      next.gst_number = "Verify this GSTIN with the GST department to continue";
    } else if (register.kind !== "idle" && register.gstin === gst) {
      // Cancelled, suspended or not on the register. A lookup still in flight
      // or one that failed does not block; the server checks again either way.
      const blocking = gstRegisterBlockingError(register);
      if (blocking) next.gst_number = blocking;
    }
    if (!pan) next.pan_number = "Required";
    else if (!PAN_RE.test(pan)) next.pan_number = "Enter a valid 10-character PAN";
    else if (gst && GSTIN_RE.test(gst) && gst.slice(2, 12) !== pan) {
      next.pan_number = "This PAN doesn't match the PAN inside the GSTIN";
    }
    if (!draft.line1.trim()) next.line1 = "Required";
    if (!draft.city.trim()) next.city = "Required";
    if (!draft.district.trim()) next.district = "Required";
    if (!draft.state.trim()) next.state = "Choose your state";
    // Same rule as sellers_pickup_pincode_check: a PIN never starts with 0.
    if (!/^[1-9][0-9]{5}$/.test(draft.pincode)) next.pincode = "Enter a valid 6-digit pincode";
    // Only a definite refusal blocks. An unreachable lookup must not: the
    // server re-checks on submit, and an Ekart outage is not the applicant's
    // fault to be stuck behind.
    else if (isPickupRefused(pickupCheck)) {
      next.pincode = "Ekart does not collect from this pincode — enter the nearest one they do";
    }
    if (!draft.agreement_accepted) next.agreement_accepted = "Accept the seller agreement to continue";
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setPending(true);
    setServerError(null);
    const res = await fetch("/api/seller/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_name: draft.business_name,
        contact_phone: draft.contact_phone,
        alternate_phone: draft.alternate_phone,
        contact_email: draft.contact_email.trim(),
        gst_number: gst,
        gst_enrolment_id: gst ? undefined : enrolment,
        pan_number: pan,
        pickup_address: {
          line1: draft.line1,
          city: draft.city,
          district: draft.district,
          state: draft.state,
          pincode: draft.pincode
        },
        reason: draft.reason || undefined,
        agreement_accepted: true,
        agreement_version: SELLER_AGREEMENT_VERSION
      })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      if (data.reason === "not_authenticated") {
        router.push("/login?next=/seller/apply");
        return;
      }
      if (data.reason === "google_account_required") {
        setServerError("Seller accounts are created with Google. Sign out, then sign up again with Continue with Google.");
        return;
      }
      if (data.reason === "invalid_email") {
        setErrors(e => ({ ...e, contact_email: "Enter a valid email" }));
        return;
      }
      if (typeof data.reason === "string" && data.reason.startsWith("alternate_phone_")) {
        const again = checkAlternatePhone(draft.alternate_phone, draft.contact_phone);
        setErrors(e => ({ ...e, alternate_phone: again.ok ? "Enter a different 10-digit mobile number" : again.error }));
        return;
      }
      if (data.reason === "invalid_gst" || data.reason === "gst_required") {
        setErrors(e => ({ ...e, gst_number: "Enter a valid 15-character GSTIN" }));
        return;
      }
      // The proof did not survive to the server: a stale tab, or a GSTIN edited
      // after verifying. Drop the verified state so the field unlocks and the
      // Verify button comes back, rather than leaving them stuck on a form that
      // looks complete.
      if (data.reason === "gst_not_verified" || data.reason === "gst_verification_untrusted") {
        setVerified(null);
        setErrors(e => ({ ...e, gst_number: "Verify this GSTIN with the GST department to continue" }));
        return;
      }
      if (data.reason === "enrolment_required" || data.reason === "invalid_enrolment_id") {
        setErrors(e => ({
          ...e,
          gst_enrolment_id:
            data.reason === "enrolment_required"
              ? "Required when you don't have a GSTIN"
              : "Enter it exactly as the GST portal shows it (letters and digits)"
        }));
        return;
      }
      if (data.reason === "gst_not_registered") {
        setErrors(e => ({
          ...e,
          gst_number: "This GSTIN isn't on the GST register. Check it for a typo, or leave the field blank."
        }));
        return;
      }
      if (data.reason === "gst_inactive") {
        setErrors(e => ({
          ...e,
          gst_number: "This GSTIN is not active on the GST register. Use an active GSTIN, or leave the field blank."
        }));
        return;
      }
      if (data.reason === "gstin_taken") {
        setErrors(e => ({
          ...e,
          gst_number: "This GSTIN is already registered to another seller account. Contact support if that isn't right."
        }));
        return;
      }
      if (data.reason === "invalid_pan") {
        setErrors(e => ({ ...e, pan_number: "Enter a valid 10-character PAN" }));
        return;
      }
      if (data.reason === "pan_gst_mismatch") {
        setErrors(e => ({ ...e, pan_number: "This PAN doesn't match the PAN inside the GSTIN" }));
        return;
      }
      if (data.reason === "invalid_pincode") {
        setErrors(e => ({ ...e, pincode: "Enter a valid 6-digit pincode" }));
        return;
      }
      if (data.reason === "invalid_state") {
        setErrors(e => ({ ...e, state: "Choose your state from the list" }));
        return;
      }
      if (data.reason === "pickup_not_serviceable") {
        setErrors(e => ({
          ...e,
          pincode: "Ekart does not collect from this pincode — enter the nearest one they do, with an address there"
        }));
        return;
      }
      if (data.reason === "agreement_not_accepted") {
        setErrors(e => ({ ...e, agreement_accepted: "Accept the seller agreement to continue" }));
        return;
      }
      // The agreement was revised while this form was open, so what they ticked
      // is no longer the published text. Reload rather than record the wrong
      // version against their application.
      if (data.reason === "agreement_outdated") {
        setDraft(d => ({ ...d, agreement_accepted: false }));
        setServerError("The seller agreement was updated. Reload the page and review it before submitting.");
        return;
      }
      setServerError(data.reason === "already_pending" ? "You already have a pending application." : "Couldn't submit.");
      return;
    }
    router.push("/seller/apply/pending");
  }

  return (
    <form className="bg-white border border-ink-200 rounded-xl p-6 mt-5 grid grid-cols-2 gap-4" onSubmit={e => e.preventDefault()}>
      <Field label="Business name" error={errors.business_name} span={2}>
        <input value={draft.business_name} onChange={e => set("business_name", e.target.value)} className={input(!!errors.business_name)} />
      </Field>
      <Field label="Contact phone" error={errors.contact_phone}>
        <input value={draft.contact_phone} onChange={e => set("contact_phone", e.target.value)} className={input(!!errors.contact_phone)} />
      </Field>
      <Field label="Alternate phone" error={errors.alternate_phone}>
        <input
          value={draft.alternate_phone}
          onChange={e => set("alternate_phone", e.target.value)}
          className={input(!!errors.alternate_phone)}
          inputMode="tel"
          placeholder="A different mobile number"
        />
      </Field>
      <Field label="Email ID" error={errors.contact_email} span={2}>
        <input
          type="email"
          value={draft.contact_email}
          onChange={e => set("contact_email", e.target.value)}
          className={input(!!errors.contact_email)}
        />
      </Field>
      {/* Not wrapped in <Field>: the control is a composite (input + button +
          its own status line), so it carries its own label and description. */}
      <div className="col-span-2">
        {gstVerificationRequired || verified ? (
        <GstVerifyField
          value={draft.gst_number}
          onChange={v => set("gst_number", v)}
          hasError={!!errors.gst_number}
          optional
          verification={verified}
          onVerified={v => {
            setVerified(v);
            setDraft(d => ({
              ...d,
              gst_number: v.gstin,
              // The GST department's own record of the business name beats
              // anything typed here, and matching it keeps invoices and the GST
              // return describing the same entity. Only fills a blank field —
              // a name they chose themselves stands.
              business_name: d.business_name.trim() || v.legal_name || ""
            }));
            setErrors(e => ({ ...e, gst_number: "", business_name: "" }));
          }}
        />
        ) : (
          // Verification switched off: a plain field. The OTP flow is not
          // offered at all, since the reason it is off is that it cannot run.
          <label className="block">
            <span className="block text-[11px] font-bold text-ink-600 uppercase tracking-wider mb-1">
              GST number <span className="normal-case tracking-normal font-semibold text-ink-500">(optional)</span>
            </span>
            <input
              value={draft.gst_number}
              onChange={e => set("gst_number", e.target.value.toUpperCase().replace(/\s/g, ""))}
              maxLength={15}
              autoCapitalize="characters"
              placeholder="15-character GSTIN"
              className={input(!!errors.gst_number)}
            />
          </label>
        )}
        {errors.gst_number ? (
          <p className="text-danger-700 text-xs mt-1 font-semibold">{errors.gst_number}</p>
        ) : plainGstField && register.kind !== "idle" ? (
          <GstRegisterStatus state={register} />
        ) : (
          <p className="text-ink-500 text-xs mt-1">
            Leave it blank if your business is not registered for GST. You can add it later from your account.
          </p>
        )}
      </div>
      {/* No GSTIN: GST law lets them sell online only within their own state,
          and only with the portal's enrolment number (Notification 37/2023). */}
      {!draft.gst_number.trim() && (
        <Field
          label="GST enrolment number"
          error={errors.gst_enrolment_id}
          hint={`Needed when you have no GSTIN. Without a GSTIN you can sell only within your own state. ${ENROLMENT_HOW_TO}`}
          span={2}
        >
          <input
            value={draft.gst_enrolment_id}
            onChange={e => set("gst_enrolment_id", normalizeEnrolmentId(e.target.value))}
            maxLength={25}
            autoCapitalize="characters"
            placeholder="Enrolment number from the GST portal"
            className={`${input(!!errors.gst_enrolment_id)} font-mono tracking-wider`}
          />
        </Field>
      )}
      <Field
        label="PAN number"
        error={errors.pan_number}
        hint="We use this for payouts and TDS. Auto-filled from the GSTIN when you enter one."
      >
        <input
          value={draft.pan_number}
          onChange={e => set("pan_number", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          maxLength={10}
          placeholder="AAAAA0000A"
          className={`${input(!!errors.pan_number)} font-mono tracking-wider`}
        />
      </Field>
      <Field label="Pickup address" error={errors.line1} span={2}>
        <input value={draft.line1} onChange={e => set("line1", e.target.value)} className={input(!!errors.line1)} placeholder="Address line 1" />
      </Field>
      <Field
        label="Pincode"
        error={errors.pincode}
        hint={pincodeLookup === "loading" ? "Looking up city, district & state…" : pincodeLookup === "not_found" ? "Couldn't auto-detect — enter the city and district, and choose the state" : undefined}
      >
        <input
          value={draft.pincode}
          onChange={e => set("pincode", e.target.value.replace(/\D/g, ""))}
          maxLength={6}
          inputMode="numeric"
          className={input(!!errors.pincode)}
        />
        {/* The pincode error already says it when submit was attempted; this is
            the live verdict as they type, before they get that far. */}
        {!errors.pincode && <PickupPincodeVerdict state={pickupCheck} />}
      </Field>
      <Field label="City" error={errors.city}>
        <input value={draft.city} onChange={e => set("city", e.target.value)} className={input(!!errors.city)} placeholder={pincodeLookup === "loading" ? "Auto-filling…" : undefined} />
      </Field>
      <Field label="District" error={errors.district}>
        <input value={draft.district} onChange={e => set("district", e.target.value)} className={input(!!errors.district)} placeholder={pincodeLookup === "loading" ? "Auto-filling…" : undefined} />
      </Field>
      <Field label="State" error={errors.state}>
        {/* From the pincode, never typed: without a GSTIN a seller sells only
            inside this state, so it has to be the real one. */}
        <StateFromPincode
          pincode={draft.pincode}
          value={draft.state}
          onChange={v => set("state", v)}
          hasError={!!errors.state}
          className={input(!!errors.state)}
        />
      </Field>
      <Field label="What will you sell? (optional)" span={2}>
        <textarea value={draft.reason} onChange={e => set("reason", e.target.value)} rows={3} className={`${input(false)} h-auto py-2`} />
      </Field>
      <div className="col-span-2 mt-1 rounded-md border border-ink-200 bg-[var(--bg-page)] p-4">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.agreement_accepted}
            onChange={e => set("agreement_accepted", e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-orange-500 cursor-pointer"
          />
          <span className="text-[13px] text-ink-700 leading-relaxed">
            On behalf of this business, I have read and accept the{" "}
            {/* Opened in a new tab on purpose — this form keeps its state in memory,
                so navigating away would wipe everything typed so far. */}
            <Link
              href="/seller-policy"
              target="_blank"
              rel="noreferrer"
              className="text-orange-600 font-semibold hover:underline"
            >
              seller policy &amp; agreement
            </Link>
            , the{" "}
            <Link href="/terms" target="_blank" rel="noreferrer" className="text-orange-600 hover:underline">
              terms of service
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" target="_blank" rel="noreferrer" className="text-orange-600 hover:underline">
              privacy policy
            </Link>
            .
          </span>
        </label>
        {errors.agreement_accepted ? (
          <p className="text-danger-700 text-xs mt-2 font-semibold pl-[26px]">{errors.agreement_accepted}</p>
        ) : (
          <p className="text-ink-500 text-xs mt-2 pl-[26px]">
            Agreement version {SELLER_AGREEMENT_UPDATED}. We record which version you accepted and when.
          </p>
        )}
      </div>
      {serverError && <p className="col-span-2 text-danger-700 text-sm font-semibold">{serverError}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={pending}
        className="col-span-2 h-12 mt-2 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600"
      >
        {pending ? "Submitting…" : "Submit application"}
      </button>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  span = 1,
  children
}: {
  label: string;
  error?: string;
  hint?: string;
  span?: 1 | 2;
  children: React.ReactNode;
}) {
  // The label is bound to the control it sits above by injecting a generated id
  // into the single child, so every call site stays a plain <input>/<textarea>.
  // Without this the labels are decorative text: screen readers announce an
  // unnamed box, and tests can only reach the fields by DOM position.
  const id = useId();
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<{ id?: string }>, { id })
    : children;

  return (
    <div className={span === 2 ? "col-span-2" : undefined}>
      <label htmlFor={id} className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
        {label}
      </label>
      <div className="mt-1">{control}</div>
      {error && <p className="text-danger-700 text-xs mt-1 font-semibold">{error}</p>}
      {!error && hint && <p className="text-ink-500 text-xs mt-1">{hint}</p>}
    </div>
  );
}

function input(hasError: boolean) {
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
    hasError ? "border-danger-500" : "border-ink-200"
  }`;
}
