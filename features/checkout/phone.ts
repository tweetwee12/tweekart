import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { normalizeIndianPhone } from "@/lib/phone";
import { generateOtpCode, hashOtpCode, verifyOtpHash } from "@/lib/otp/code";
import { sendWhatsappOtp } from "@/lib/otp/whatsapp";

const OTP_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;

function otpSecret(): string {
  const s = process.env.OTP_HMAC_SECRET;
  if (!s) throw new Error("OTP_HMAC_SECRET not configured");
  return s;
}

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

export type CreateChallengeResult =
  | { ok: true }
  | { ok: false; reason: "invalid_phone" | "throttled" | "send_failed" };

export async function createChallenge(userId: string, phone: string): Promise<CreateChallengeResult> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return { ok: false, reason: "invalid_phone" };

  // Already verified — nothing to send. Treat as success so the UI clears.
  if (await isPhoneVerified(userId, normalized)) return { ok: true };

  const sb = await supabaseServer();

  // Throttle: cap sends per user per rolling hour.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countErr } = await sb
    .from("phone_otp_challenges")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (countErr) throw countErr;
  if ((count ?? 0) >= MAX_SENDS_PER_HOUR) return { ok: false, reason: "throttled" };

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();

  const { error: insErr } = await sb.from("phone_otp_challenges").insert({
    user_id: userId,
    phone: normalized,
    code_hash: hashOtpCode(code, otpSecret()),
    expires_at: expiresAt
  });
  if (insErr) throw insErr;

  const sent = await sendWhatsappOtp(normalized, code);
  if (!sent.ok) return { ok: false, reason: "send_failed" };
  return { ok: true };
}

export type VerifyChallengeResult =
  | { ok: true }
  | { ok: false; reason: "invalid_phone" | "no_challenge" | "expired" | "too_many_attempts" | "invalid_code" };

export async function verifyChallenge(userId: string, phone: string, code: string): Promise<VerifyChallengeResult> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return { ok: false, reason: "invalid_phone" };

  // Mock mode: accept the canonical code and record the number directly. Keeps
  // e2e independent of a stored challenge / real WhatsApp send.
  if (process.env.OTP_MOCK === "1" && code === "123456") {
    const sb0 = await supabaseServer();
    const { error: upErr0 } = await sb0
      .from("verified_phones")
      .upsert({ user_id: userId, phone: normalized }, { onConflict: "user_id,phone" });
    if (upErr0) throw upErr0;
    return { ok: true };
  }

  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("phone_otp_challenges")
    .select("id, code_hash, expires_at, attempts")
    .eq("user_id", userId)
    .eq("phone", normalized)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;

  const challenge = data as { id: string; code_hash: string; expires_at: string; attempts: number } | null;
  if (!challenge) return { ok: false, reason: "no_challenge" };
  if (new Date(challenge.expires_at).getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };

  if (!verifyOtpHash(code, challenge.code_hash, otpSecret())) {
    await sb
      .from("phone_otp_challenges")
      .update({ attempts: challenge.attempts + 1 })
      .eq("id", challenge.id);
    return { ok: false, reason: "invalid_code" };
  }

  // Correct: consume the challenge and record the verified number (idempotent).
  await sb.from("phone_otp_challenges").update({ consumed_at: new Date().toISOString() }).eq("id", challenge.id);
  const { error: upErr } = await sb
    .from("verified_phones")
    .upsert({ user_id: userId, phone: normalized }, { onConflict: "user_id,phone" });
  if (upErr) throw upErr;
  return { ok: true };
}
