import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { normalizeIndianPhone } from "@/lib/phone";
import { getGstVerification } from "./gst";

/**
 * Seller-editable business identity, and the admin verification queue it goes
 * through (migration 061).
 *
 * A seller can change their business name, contact phone, GSTIN and PAN, but
 * none of it takes effect on submit: these are the identifiers invoices, GST
 * returns and payouts are filed against, so an edit becomes a REQUEST that an
 * admin verifies. Until then the live record is untouched and the seller sees
 * both what is live and what is awaiting review.
 *
 * Where the live values live: `sellers.{contact_phone,gst_number,pan_number}`,
 * falling back to the approved `seller_applications` row while those columns
 * are still NULL. See the migration for why the application row is not simply
 * overwritten.
 */

// GSTIN: 2-digit state code, 10-char PAN, entity number, 'Z', checksum.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
// PAN: AAAAA9999A.
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const MAX_BUSINESS_NAME = 120;

export type SellerProfileValues = {
  business_name: string;
  contact_phone: string | null;
  gst_number: string | null;
  pan_number: string | null;
};

export type SellerProfileChangeRequest = {
  id: string;
  status: "pending" | "approved" | "rejected";
  business_name: string;
  contact_phone: string;
  gst_number: string | null;
  pan_number: string;
  rejection_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export type SellerProfile = {
  /** What is live and verified right now. */
  current: SellerProfileValues;
  /** The open request, if the seller has one awaiting review. */
  pending: SellerProfileChangeRequest | null;
  /**
   * The most recent decided request, so a rejection can be shown with its
   * reason instead of silently vanishing. Null once superseded by a new
   * pending request.
   */
  lastDecided: SellerProfileChangeRequest | null;
};

/** The seller's live identity plus anything queued against it. */
export async function getSellerBusinessProfile(userId: string): Promise<SellerProfile> {
  const sb = await supabaseServer();

  const [{ data: seller }, { data: app }, { data: requests, error: requestsErr }] = await Promise.all([
    sb.from("sellers").select("business_name, contact_phone, gst_number, pan_number").eq("user_id", userId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("contact_phone, gst_number, pan_number")
      .eq("user_id", userId)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from("seller_profile_change_requests")
      .select("id, status, business_name, contact_phone, gst_number, pan_number, rejection_reason, created_at, reviewed_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5)
  ]);
  // Never swallow this one: an unreadable queue would render as "no pending
  // request", which invites a duplicate submit and hides the outage.
  if (requestsErr) throw requestsErr;

  const rows = (requests ?? []) as SellerProfileChangeRequest[];
  const pending = rows.find(r => r.status === "pending") ?? null;
  // Only worth surfacing a decision the seller has not already acted on: once
  // they submit again, the old rejection is history.
  const lastDecided = pending ? null : rows.find(r => r.status !== "pending") ?? null;

  return {
    current: liveIdentity(seller, app),
    pending,
    lastDecided
  };
}

type SellerRow = { business_name?: string | null; contact_phone?: string | null; gst_number?: string | null; pan_number?: string | null } | null;
type AppRow = { contact_phone?: string | null; gst_number?: string | null; pan_number?: string | null } | null;

/**
 * Resolve the live values from the seller record, falling back to the approved
 * application.
 *
 * The fallback is what makes this safe to deploy against a database where
 * migration 061's backfill has not run yet: a NULL column reads through to the
 * application value the app was already showing, rather than blanking the
 * seller's GSTIN on every invoice.
 */
export function liveIdentity(seller: SellerRow, app: AppRow): SellerProfileValues {
  return {
    business_name: seller?.business_name ?? "",
    contact_phone: seller?.contact_phone ?? app?.contact_phone ?? null,
    gst_number: seller?.gst_number ?? app?.gst_number ?? null,
    pan_number: seller?.pan_number ?? app?.pan_number ?? null
  };
}

export type SellerProfileDraft = {
  business_name: string;
  contact_phone: string;
  gst_number?: string | null;
  pan_number: string;
};

export type SubmitResult =
  | { ok: true; id: string }
  | { ok: false; reason: string; field?: keyof SellerProfileDraft };

/**
 * Queue an identity change for admin verification.
 *
 * Validation mirrors submitSellerApplication() deliberately — a seller must not
 * be able to reach a state through the edit form that the application form
 * would have rejected, particularly the PAN-inside-GSTIN check: the two have to
 * describe the same entity or TDS gets filed against the wrong PAN at payout.
 */
export async function submitSellerProfileChange(userId: string, draft: SellerProfileDraft): Promise<SubmitResult> {
  const business_name = (draft.business_name ?? "").trim();
  if (business_name.length === 0) return { ok: false, reason: "name_required", field: "business_name" };
  if (business_name.length > MAX_BUSINESS_NAME) return { ok: false, reason: "name_too_long", field: "business_name" };

  const phone = normalizeIndianPhone(draft.contact_phone);
  if (!phone) return { ok: false, reason: "invalid_phone", field: "contact_phone" };
  // Stored as the bare 10-digit subscriber number, which is the shape every
  // existing seller_applications row uses; normalizeIndianPhone has already
  // proved it is a real Indian mobile.
  const contact_phone = phone.replace(/^\+91/, "");

  const pan = (draft.pan_number ?? "").trim().toUpperCase();
  if (!PAN_RE.test(pan)) return { ok: false, reason: "invalid_pan", field: "pan_number" };

  const gst = (draft.gst_number ?? "").trim().toUpperCase();
  if (gst.length > 0 && !GSTIN_RE.test(gst)) return { ok: false, reason: "invalid_gst", field: "gst_number" };
  // A GSTIN embeds its holder's PAN at characters 3–12.
  if (gst.length > 0 && gst.slice(2, 12) !== pan) return { ok: false, reason: "pan_gst_mismatch", field: "gst_number" };

  // The GSTIN lock (migration 070). Once GSTN has confirmed a seller controls a
  // registration, that is the one they trade under: this queue cannot be used
  // to swap in a second GSTIN, or to quietly drop the verified one, because an
  // admin approving the request in good faith would overwrite proven identity
  // with an unproven string. Everything else on the form still edits freely.
  const verified = await getGstVerification(userId);
  if (verified && gst !== verified.gstin) {
    return { ok: false, reason: gst.length === 0 ? "gst_locked_removal" : "gst_locked", field: "gst_number" };
  }

  const sb = await supabaseServer();

  const [{ data: seller }, { data: app }] = await Promise.all([
    sb.from("sellers").select("business_name, contact_phone, gst_number, pan_number").eq("user_id", userId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("contact_phone, gst_number, pan_number")
      .eq("user_id", userId)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);
  if (!seller) return { ok: false, reason: "not_a_seller" };

  const current = liveIdentity(seller, app);
  // Nothing to verify if nothing moved — saying so beats parking a no-op in the
  // admin queue for someone to approve.
  if (
    current.business_name === business_name &&
    (current.contact_phone ?? "") === contact_phone &&
    (current.gst_number ?? "") === gst &&
    (current.pan_number ?? "") === pan
  ) {
    return { ok: false, reason: "no_changes" };
  }

  const { data: open, error: openErr } = await sb
    .from("seller_profile_change_requests")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "pending")
    .maybeSingle();
  if (openErr) return { ok: false, reason: openErr.message };
  if (open) return { ok: false, reason: "already_pending" };

  const { data, error } = await sb
    .from("seller_profile_change_requests")
    .insert({
      user_id: userId,
      business_name,
      contact_phone,
      gst_number: gst.length > 0 ? gst : null,
      pan_number: pan,
      previous: current
    })
    .select("id")
    .single();

  // The partial unique index is the real guard against a double submit; a race
  // that slips past the check above surfaces here.
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "already_pending" };
    return { ok: false, reason: error.message };
  }
  return { ok: true, id: data.id as string };
}
