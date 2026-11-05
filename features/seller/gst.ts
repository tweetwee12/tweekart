import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { gstProvider } from "@/lib/gst/provider";
import type { GstFailureReason, GstIdentity } from "@/lib/gst/types";

/**
 * GSTIN ownership verification for sellers (migration 070).
 *
 * The rules the seller flow is built on, all enforced here and in the database
 * rather than in the form:
 *
 *   - A GSTIN counts as the seller's only once GSTN itself has said so, by
 *     answering our OTP handshake for a username that holds that GSTIN.
 *   - One verified GSTIN per account. Once verified it is fixed; a second,
 *     different GSTIN is refused rather than added.
 *   - One account per GSTIN, platform-wide. The same registration cannot be
 *     spread across several seller logins to dodge a suspension or split a
 *     commission tier.
 *
 * The last two are `primary key (user_id)` and `unique (gstin)` on
 * gst_verifications. The checks below exist to produce a decent error message;
 * the constraints exist to actually hold under a race.
 */

// 2-digit state code, 10-char PAN, entity number, 'Z', checksum. Kept in sync
// with the copies in features/seller/server.ts and features/seller/profile.ts.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** GSTN caps its own OTP attempts; this is ours, and it is stricter. */
const MAX_OTP_ATTEMPTS = 5;

export type GstVerification = {
  gstin: string;
  gst_username: string;
  legal_name: string | null;
  trade_name: string | null;
  constitution: string | null;
  taxpayer_type: string | null;
  registration_date: string | null;
  principal_address: string | null;
  gstn_status: string | null;
  provider: string;
  verified_at: string;
};

export type GstStartReason =
  | GstFailureReason
  | "invalid_gstin"
  | "invalid_username"
  /** This account already proved a different GSTIN — the "no extra GSTIN" rule. */
  | "already_verified"
  /** Another Tweekart account already holds this GSTIN. */
  | "gstin_taken"
  | "write_failed";

export type GstConfirmReason =
  | GstStartReason
  /** No handshake in progress — they never started one, or it aged out. */
  | "no_session"
  | "session_expired";

export type GstStartResult = { ok: true } | { ok: false; reason: GstStartReason };
export type GstConfirmResult = { ok: true; verification: GstVerification } | { ok: false; reason: GstConfirmReason };

/** This seller's verified GSTIN, if they have one. */
export async function getGstVerification(userId: string): Promise<GstVerification | null> {
  const sb = supabaseAdmin();
  const { data, error } = await sb
    .from("gst_verifications")
    .select(
      "gstin, gst_username, legal_name, trade_name, constitution, taxpayer_type, registration_date, principal_address, gstn_status, provider, verified_at"
    )
    .eq("user_id", userId)
    .maybeSingle();
  // A read failure must not read as "not verified" — that would silently let
  // an already-verified seller start a second handshake for another GSTIN.
  if (error) throw error;
  return (data as GstVerification | null) ?? null;
}

export type SellerGstStatus = {
  /** The GSTIN this account proved with GSTN, or null if it never has. */
  verified: string | null;
  /** What the seller record says, proven or not. Null for a seller with none. */
  recorded: string | null;
  /** Business name GSTN gave at verification, for the "verified" confirmation. */
  legal_name: string | null;
  verified_at: string | null;
  /**
   * GST portal enrolment number, for a seller with no GSTIN (migration 102).
   * They may sell only within their own state, and only once they hold one.
   */
  enrolment_id: string | null;
};

/**
 * Whether an already-approved seller still owes us a GST verification.
 *
 * Sellers who signed up before migration 070 have a GSTIN nobody ever proved —
 * it was typed into a form and eyeballed by an admin. The dashboard banner and
 * the account page both need to know that, and neither needs the full profile
 * (three queries), so this is the cheap version.
 *
 * `recorded` follows the same fallback as liveIdentity(): sellers.gst_number
 * first, then the approved application, because migration 061's backfill leaves
 * the column NULL for sellers who have never edited their details.
 */
export async function getSellerGstStatus(userId: string): Promise<SellerGstStatus> {
  const sb = supabaseAdmin();
  const [verification, { data: seller }, { data: app }] = await Promise.all([
    getGstVerification(userId),
    sb.from("sellers").select("gst_number, gst_enrolment_id").eq("user_id", userId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("gst_number, gst_enrolment_id")
      .eq("user_id", userId)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);

  type Row = { gst_number?: string | null; gst_enrolment_id?: string | null } | null;
  const s = seller as Row;
  const a = app as Row;
  const recorded = s?.gst_number || a?.gst_number || null;

  return {
    verified: verification?.gstin ?? null,
    recorded,
    legal_name: verification?.legal_name ?? null,
    verified_at: verification?.verified_at ?? null,
    // Meaningless once they hold a GSTIN — registration supersedes enrolment.
    enrolment_id: recorded ? null : (s?.gst_enrolment_id || a?.gst_enrolment_id || null)
  };
}

/**
 * Has this exact GSTIN been proven by this user? The apply and profile paths
 * gate on this, so a seller cannot type one GSTIN into the verify modal and a
 * different one into the form.
 */
export async function isGstinVerifiedBy(userId: string, gstin: string): Promise<boolean> {
  const verification = await getGstVerification(userId);
  return verification?.gstin === gstin.trim().toUpperCase();
}

/**
 * Informational pre-check shown before the seller is sent off to gst.gov.in.
 *
 * Proves nothing — the public Search Taxpayer API answers for any GSTIN. It is
 * here so somebody who fat-fingered a digit finds out now rather than after
 * switching on API access and waiting for an OTP that was never going to come.
 */
export async function lookupGstin(gstin: string): Promise<GstIdentity | null> {
  const value = gstin.trim().toUpperCase();
  if (!GSTIN_RE.test(value)) return null;
  try {
    return await gstProvider().lookup(value);
  } catch {
    return null;
  }
}

/**
 * Step one: ask GSTN to send the OTP.
 *
 * Both ownership rules are checked before we bother the taxpayer, so a seller
 * trying to claim a GSTIN that is already spoken for is told immediately
 * instead of after receiving a code that could never be accepted.
 */
export async function startGstVerification(
  userId: string,
  input: { gstin: string; username: string; ip: string }
): Promise<GstStartResult> {
  const gstin = input.gstin.trim().toUpperCase();
  if (!GSTIN_RE.test(gstin)) return { ok: false, reason: "invalid_gstin" };

  // GST portal usernames are 8–15 characters. Checking the shape here keeps an
  // obvious typo from burning one of GSTN's rate-limited OTP requests.
  const username = input.username.trim();
  if (username.length < 8 || username.length > 15 || /\s/.test(username)) {
    return { ok: false, reason: "invalid_username" };
  }

  const conflict = await claimConflict(userId, gstin);
  if (conflict) return { ok: false, reason: conflict };

  const result = await gstProvider().requestOtp({ gstin, username, ip: input.ip });
  if (!result.ok) return { ok: false, reason: result.reason };

  const sb = supabaseAdmin();
  // Replace rather than upsert: a new handshake gets a new app key, and the
  // old one must not survive to be paired with the new OTP. The unique index
  // on user_id makes "delete then insert" the whole story.
  await sb.from("gst_verification_sessions").delete().eq("user_id", userId);
  const { error } = await sb.from("gst_verification_sessions").insert({
    user_id: userId,
    gstin,
    gst_username: username,
    app_key: result.session.app_key,
    txn: result.session.txn
  });
  if (error) {
    console.error("[gst] could not store verification session:", error);
    return { ok: false, reason: "write_failed" };
  }
  return { ok: true };
}

/**
 * Step two: hand GSTN the OTP and record the proof.
 *
 * The GSTIN comes off the stored session, never off the request — otherwise a
 * seller could request an OTP for a GSTIN they hold and then submit the code
 * against someone else's.
 */
export async function confirmGstVerification(
  userId: string,
  input: { otp: string; ip: string }
): Promise<GstConfirmResult> {
  const otp = input.otp.trim();
  if (!/^\d{4,8}$/.test(otp)) return { ok: false, reason: "invalid_otp" };

  const sb = supabaseAdmin();
  const { data: session, error: sessionErr } = await sb
    .from("gst_verification_sessions")
    .select("id, gstin, gst_username, app_key, txn, attempts, expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (sessionErr) {
    console.error("[gst] could not read verification session:", sessionErr);
    return { ok: false, reason: "write_failed" };
  }
  if (!session) return { ok: false, reason: "no_session" };

  const row = session as {
    id: string;
    gstin: string;
    gst_username: string;
    app_key: string;
    txn: string;
    attempts: number;
    expires_at: string;
  };

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await sb.from("gst_verification_sessions").delete().eq("id", row.id);
    return { ok: false, reason: "session_expired" };
  }
  if (row.attempts >= MAX_OTP_ATTEMPTS) {
    await sb.from("gst_verification_sessions").delete().eq("id", row.id);
    return { ok: false, reason: "too_many_attempts" };
  }

  // Re-check the claim: another account could have verified this GSTIN in the
  // minutes since the OTP was sent.
  const conflict = await claimConflict(userId, row.gstin);
  if (conflict) return { ok: false, reason: conflict };

  // Count the attempt BEFORE calling out, so a crash or timeout mid-call
  // cannot be replayed for a free guess.
  await sb
    .from("gst_verification_sessions")
    .update({ attempts: row.attempts + 1 })
    .eq("id", row.id);

  const provider = gstProvider();
  const result = await provider.confirmOtp({
    gstin: row.gstin,
    username: row.gst_username,
    ip: input.ip,
    otp,
    session: { app_key: row.app_key, txn: row.txn }
  });
  if (!result.ok) {
    // A spent OTP is worth nothing; drop the session so they restart cleanly
    // rather than grinding attempts against a code GSTN has already retired.
    if (result.reason === "otp_expired" || result.reason === "too_many_attempts") {
      await sb.from("gst_verification_sessions").delete().eq("id", row.id);
    }
    return { ok: false, reason: result.reason };
  }

  const identity = result.identity;
  const record = {
    user_id: userId,
    gstin: row.gstin,
    gst_username: row.gst_username,
    legal_name: identity.legal_name,
    trade_name: identity.trade_name,
    constitution: identity.constitution,
    taxpayer_type: identity.taxpayer_type,
    registration_date: identity.registration_date,
    principal_address: identity.principal_address,
    gstn_status: identity.status,
    provider: provider.name,
    txn: row.txn,
    verified_at: new Date().toISOString()
  };

  // onConflict user_id, so re-proving the SAME GSTIN refreshes the business
  // details instead of failing. A DIFFERENT GSTIN never reaches here —
  // claimConflict rejected it — and if one somehow raced through, the unique
  // index on gstin catches it below.
  const { error } = await sb.from("gst_verifications").upsert(record, { onConflict: "user_id" });
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "gstin_taken" };
    console.error("[gst] could not store verification:", error);
    return { ok: false, reason: "write_failed" };
  }

  await sb.from("gst_verification_sessions").delete().eq("id", row.id);

  // Keep the live seller record in step for sellers verifying after approval.
  // No-op for an applicant, who has no `sellers` row yet — theirs is stamped
  // by the admin approval path.
  await sb
    .from("sellers")
    .update({ gst_number: row.gstin, gst_verified_at: record.verified_at })
    .eq("user_id", userId);

  // `record` carries user_id and txn, which are ours and not the caller's
  // business; the public shape is everything else.
  const { user_id: _userId, txn: _txn, ...verification } = record;
  return { ok: true, verification };
}

/**
 * The two ownership rules, as a single check.
 *
 * Returns the reason this user may not claim this GSTIN, or null if they may.
 */
async function claimConflict(userId: string, gstin: string): Promise<"already_verified" | "gstin_taken" | null> {
  const sb = supabaseAdmin();

  const mine = await getGstVerification(userId);
  // The rule the user asked for: a verified business cannot bolt on a second
  // GSTIN. Re-proving the same one is fine — that is a refresh, not an addition.
  if (mine && mine.gstin !== gstin) return "already_verified";

  const { data: holder, error } = await sb
    .from("gst_verifications")
    .select("user_id")
    .eq("gstin", gstin)
    .maybeSingle();
  if (error) throw error;
  if (holder && (holder as { user_id: string }).user_id !== userId) return "gstin_taken";

  return null;
}

/**
 * Is this verification one a real GSTN handshake produced?
 *
 * The mock adapter exists so the seller suite is testable without a GSP
 * contract, but a row it wrote must never be enough to open a real seller
 * account. Called by submitSellerApplication.
 */
export function isTrustworthyVerification(verification: GstVerification): boolean {
  if (verification.provider !== "mock") return true;
  // Mock proofs are accepted only where nothing real can be: local dev and the
  // Playwright suite. A production deploy that somehow lost its GSP
  // credentials fails closed — an unverifiable seller is better than a
  // pretend-verified one.
  return process.env.NODE_ENV !== "production";
}
