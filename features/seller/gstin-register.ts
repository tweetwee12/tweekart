import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchGstinRecord, isGstinApiConfigured, type GstinApiData } from "@/lib/gstinapi";
import type { GstRegisterCheck, GstRegisterRecord } from "@/lib/gst/register";

/**
 * The GST register, through gstinapi.in, behind a cache (migration 101).
 *
 * Every successful lookup costs a paid credit, and the same GSTIN is asked
 * about several times over one application — the form as they type, the apply
 * route on submit, the admin at review — so all three read `gstin_lookups`
 * first and only call out when the row is missing or stale.
 *
 * The result is a lookup, never a proof of ownership; see lib/gst/register.ts.
 */

// Same rule as features/seller/server.ts and the apply form.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** A found record is trusted for a day: registrations rarely change faster. */
const FOUND_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** "Not registered" is re-asked sooner — a brand-new registration can lag. */
const NOT_FOUND_MAX_AGE_MS = 60 * 60 * 1000;
/**
 * Fresh (paid) lookups one account may cause per rolling day. A real applicant
 * needs one or two; this stops a signed-in user spending the credit balance by
 * feeding the form GSTINs. Admin re-checks are not counted.
 */
const DAILY_FRESH_LOOKUPS_PER_ACCOUNT = 10;

const COLUMNS =
  "gstin, found, legal_name, trade_name, status, taxpayer_type, constitution, registration_date, cancellation_date, state_code, address, pincode, block_status, checked_at";

export async function checkGstinRegister(
  gstinInput: string,
  opts: {
    /** Whose request this is — counted against their daily allowance. */
    userId: string;
    /** Admin re-check: skip the cache and the allowance. */
    force?: boolean;
  }
): Promise<GstRegisterCheck> {
  const gstin = gstinInput.trim().toUpperCase();
  if (!GSTIN_RE.test(gstin)) return { ok: false, reason: "invalid_gstin" };

  // Local dev and Playwright have no key. A stand-in keeps the form testable;
  // its answers are never written, because dev and prod share one database
  // and a pretend record would be read back as the register's.
  if (!isGstinApiConfigured() && process.env.NODE_ENV === "development") {
    return { ok: true, record: mockRecord(gstin) };
  }

  const sb = supabaseAdmin();
  const { data: cachedRow, error: cacheErr } = await sb.from("gstin_lookups").select(COLUMNS).eq("gstin", gstin).maybeSingle();
  if (cacheErr) console.error("[gstin-register] cache read failed:", cacheErr.message);
  const cached = (cachedRow as GstRegisterRecord | null) ?? null;

  if (cached && !opts.force && isFresh(cached)) return { ok: true, record: cached };
  if (!isGstinApiConfigured()) {
    // A stale answer beats none: the admin still sees what it was.
    return cached ? { ok: true, record: cached } : { ok: false, reason: "not_configured" };
  }

  if (!opts.force) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await sb
      .from("gstin_lookups")
      .select("gstin", { count: "exact", head: true })
      .eq("requested_by", opts.userId)
      .gte("checked_at", since);
    // Cannot count → cannot cap → do not spend. Fails closed on money; the
    // application itself still goes through, unchecked.
    if (error) {
      console.error("[gstin-register] could not count lookups:", error.message);
      return cached ? { ok: true, record: cached } : { ok: false, reason: "unavailable" };
    }
    if ((count ?? 0) >= DAILY_FRESH_LOOKUPS_PER_ACCOUNT) {
      return cached ? { ok: true, record: cached } : { ok: false, reason: "limit_reached" };
    }
  }

  const result = await fetchGstinRecord(gstin);
  if (result.kind === "invalid") return { ok: false, reason: "invalid_gstin" };
  if (result.kind === "error") {
    return cached ? { ok: true, record: cached } : { ok: false, reason: result.reason };
  }

  const record: GstRegisterRecord =
    result.kind === "found" ? fromApi(gstin, result.data) : { ...emptyRecord(gstin), found: false };

  const { error: writeErr } = await sb.from("gstin_lookups").upsert(
    {
      ...record,
      source: "gstinapi",
      raw: result.kind === "found" ? result.data.raw : null,
      requested_by: opts.userId
    },
    { onConflict: "gstin" }
  );
  // The answer is still good for this request; only the cache missed out.
  if (writeErr) console.error("[gstin-register] cache write failed:", writeErr.message);

  return { ok: true, record };
}

/**
 * Stored records for a batch of GSTINs, for the admin review list. Reads the
 * cache only — showing a page of applications must never spend credits.
 */
export async function getCachedGstinRecords(gstins: string[]): Promise<Map<string, GstRegisterRecord>> {
  const out = new Map<string, GstRegisterRecord>();
  const wanted = [...new Set(gstins.map(g => g.trim().toUpperCase()).filter(g => GSTIN_RE.test(g)))];
  if (wanted.length === 0) return out;
  const { data, error } = await supabaseAdmin().from("gstin_lookups").select(COLUMNS).in("gstin", wanted);
  // Not fatal: the review list renders "Not checked" and an admin can press
  // Check. Throwing would take the whole sellers page down with it — and does,
  // between deploying this and applying migration 101.
  if (error) {
    console.error("[gstin-register] could not read cached records:", error.message);
    return out;
  }
  for (const row of (data ?? []) as GstRegisterRecord[]) out.set(row.gstin, row);
  return out;
}

function isFresh(record: GstRegisterRecord): boolean {
  const age = Date.now() - new Date(record.checked_at).getTime();
  return age < (record.found ? FOUND_MAX_AGE_MS : NOT_FOUND_MAX_AGE_MS);
}

function emptyRecord(gstin: string): GstRegisterRecord {
  return {
    gstin,
    found: true,
    legal_name: null,
    trade_name: null,
    status: null,
    taxpayer_type: null,
    constitution: null,
    registration_date: null,
    cancellation_date: null,
    state_code: null,
    address: null,
    pincode: null,
    block_status: null,
    checked_at: new Date().toISOString()
  };
}

function fromApi(gstin: string, d: GstinApiData): GstRegisterRecord {
  const { raw: _raw, ...fields } = d;
  return { ...emptyRecord(gstin), ...fields, found: true };
}

/**
 * Dev-only stand-in. The 13th character (the entity number) picks the answer,
 * so every branch of the form and the review is reachable by typing:
 *   …8Z… → Cancelled      …9Z… → not on the register     anything else → Active
 */
function mockRecord(gstin: string): GstRegisterRecord {
  const entity = gstin[12];
  if (entity === "9") return { ...emptyRecord(gstin), found: false };
  return {
    ...emptyRecord(gstin),
    legal_name: "TWEEKART TEST TRADERS PRIVATE LIMITED",
    trade_name: "Tweekart Test Traders",
    status: entity === "8" ? "Cancelled" : "Active",
    taxpayer_type: "Regular",
    constitution: "Private Limited Company",
    registration_date: "2017-07-01",
    cancellation_date: entity === "8" ? "2025-03-31" : null,
    state_code: gstin.slice(0, 2),
    address: "Ashoknagar Kalyangarh, North 24 Parganas, West Bengal",
    pincode: "743222",
    block_status: "Unblocked"
  };
}
