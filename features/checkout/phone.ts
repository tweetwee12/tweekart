import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { normalizeIndianPhone } from "@/lib/phone";
// NOTE: firebase-admin is imported lazily inside recordFirebaseVerifiedPhone, not
// at the top — a static import would pull the (ESM-incompatible) firebase-admin /
// jose / jwks-rsa chain into every route that uses this widely-shared module
// (isPhoneVerified / listVerifiedPhones → addresses, checkout, /account), which
// crashed them at runtime with ERR_REQUIRE_ESM.

// Has THIS user already verified THIS number? `phone` may be raw; it is
// normalized here so callers don't have to.
export async function isPhoneVerified(userId: string, phone: string): Promise<boolean> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return false;
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("verified_phones")
    .select("id")
    .eq("user_id", userId)
    .eq("phone", normalized)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

// The set of this user's verified numbers (E.164), for annotating addresses.
export async function listVerifiedPhones(userId: string): Promise<Set<string>> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("verified_phones")
    .select("phone")
    .eq("user_id", userId);
  if (error) throw error;
  return new Set((data ?? []).map((r) => (r as { phone: string }).phone));
}

export type RecordVerifiedResult =
  | { ok: true }
  | { ok: false; reason: "invalid_phone" | "invalid_token" | "phone_mismatch" };

// Bridge from Firebase Phone Auth to our verified_phones table. The OTP send and
// code check happen client-side via Firebase; the client then hands us the
// resulting Firebase ID token. We verify it with the Admin SDK, confirm the
// token's phone matches the address phone being verified (so a user can't verify
// one number and ship to another), and record it for this Supabase user.
export async function recordFirebaseVerifiedPhone(
  userId: string,
  idToken: string,
  phone: string
): Promise<RecordVerifiedResult> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return { ok: false, reason: "invalid_phone" };

  let tokenPhone: string | null = null;
  try {
    const { firebaseAdminAuth } = await import("@/lib/firebase/admin");
    const decoded = await firebaseAdminAuth().verifyIdToken(idToken);
    tokenPhone = decoded.phone_number ?? null;
  } catch {
    return { ok: false, reason: "invalid_token" };
  }

  if (normalizeIndianPhone(tokenPhone) !== normalized) {
    return { ok: false, reason: "phone_mismatch" };
  }

  const sb = await supabaseServer();
  const { error } = await sb
    .from("verified_phones")
    .upsert({ user_id: userId, phone: normalized }, { onConflict: "user_id,phone" });
  if (error) throw error;
  return { ok: true };
}
