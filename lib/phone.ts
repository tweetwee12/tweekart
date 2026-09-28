// Single source of truth for turning a raw phone string into an E.164 Indian
// number (+91XXXXXXXXXX) or null if it isn't a valid 10-digit Indian mobile.
// Used identically on OTP send, on the verified-number lookup, and on the
// placement-time gate — any normalization mismatch between those breaks the
// feature, so they MUST all go through this function.
export function normalizeIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Keep digits only (drop spaces, dashes, parens, leading +).
  let digits = raw.replace(/\D/g, "");
  // Strip an international/STD prefix down to the bare 10-digit subscriber number.
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // Indian mobile numbers start with 6, 7, 8, or 9.
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

/**
 * A second mobile number (migration 090) as its bare 10 digits, or why it is
 * not one. Ekart refuses an alternate equal to the main phone ("Phone and
 * Alternate Phone cannot be same"), so that is refused here too.
 */
export function checkAlternatePhone(
  alternate: string | null | undefined,
  primary: string | null | undefined
): { ok: true; value: string } | { ok: false; code: "required" | "invalid" | "same"; error: string } {
  if (!alternate || !alternate.trim()) return { ok: false, code: "required", error: "Required" };
  const alt = normalizeIndianPhone(alternate);
  if (!alt) return { ok: false, code: "invalid", error: "Enter a valid 10-digit mobile number" };
  if (alt === normalizeIndianPhone(primary)) {
    return { ok: false, code: "same", error: "Must be different from the main phone number" };
  }
  return { ok: true, value: alt.slice(3) };
}
