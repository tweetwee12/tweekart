/**
 * What the public GST register says about a GSTIN (migration 101).
 *
 * No "server-only": the seller form and the admin review both render these
 * records and judge them with the same helpers the server applies, so the
 * browser can never say "fine" about a GSTIN the apply route then refuses.
 *
 * A record is a LOOKUP, never proof of ownership — the register answers for
 * any GSTIN, including one copied off somebody else's invoice. It settles
 * "does this registration exist, is it active, whose is it"; whether the
 * applicant is that business is for the admin (name and state checks below)
 * or, once a GSP is signed, migration 070's OTP handshake.
 */
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";

export type GstRegisterRecord = {
  gstin: string;
  /** False: the register has no such GSTIN. Every other field is then null. */
  found: boolean;
  legal_name: string | null;
  trade_name: string | null;
  /** As the register words it: Active, Cancelled, Suspended, … */
  status: string | null;
  taxpayer_type: string | null;
  constitution: string | null;
  /** YYYY-MM-DD. */
  registration_date: string | null;
  /** YYYY-MM-DD. */
  cancellation_date: string | null;
  state_code: string | null;
  address: string | null;
  pincode: string | null;
  block_status: string | null;
  /** When the register was asked. ISO timestamp. */
  checked_at: string;
};

/**
 * Why a check produced no record.
 *
 * Only `invalid_gstin` is the seller's problem. The rest are ours, and an
 * application is never refused over them: it goes in unchecked, and the admin
 * reviewing it sees "Not checked" with a button to check it then.
 */
export type GstRegisterFailure =
  /** The register itself rejected the number — a typo, usually the last character. */
  | "invalid_gstin"
  /** No GSTINAPI_KEY configured. */
  | "not_configured"
  /** gstinapi.in down, out of credits, or rate-limiting us. */
  | "unavailable"
  /** This account has used its daily allowance of fresh lookups. */
  | "limit_reached";

export type GstRegisterCheck = { ok: true; record: GstRegisterRecord } | { ok: false; reason: GstRegisterFailure };

/**
 * A status that means the GSTIN cannot be traded under.
 *
 * Matched loosely because the register's wording is not a documented closed
 * set ("Cancelled", "Cancelled suo-moto", "Suspended", "Inactive"). Anything
 * else — Active, Provisional — is allowed through, and shown to the admin.
 */
export function isInactiveGstStatus(status: string | null | undefined): boolean {
  return !!status && /cancel|suspend|inactive/i.test(status);
}

export type GstRegisterVerdict = "active" | "inactive" | "not_found";

export function gstRegisterVerdict(record: GstRegisterRecord): GstRegisterVerdict {
  if (!record.found) return "not_found";
  return isInactiveGstStatus(record.status) ? "inactive" : "active";
}

export type GstRegisterFlag = { level: "danger" | "warning"; message: string };

/**
 * What an admin should look at twice before approving.
 *
 * These are hints, not rules: a business name typed as "Ma Tara Stores" and a
 * register entry for "SUBRATA DAS" (the proprietor) is normal for a sole
 * proprietorship. But a name with nothing in common, or a pickup address in a
 * state the GSTIN is not registered in, is exactly what someone using another
 * business's GSTIN looks like.
 */
export function gstRegisterFlags(input: {
  record: GstRegisterRecord;
  businessName?: string | null;
  pickupState?: string | null;
}): GstRegisterFlag[] {
  const { record } = input;
  const flags: GstRegisterFlag[] = [];

  if (!record.found) {
    flags.push({ level: "danger", message: "Not on the GST register. The GSTIN may be mistyped or made up." });
    return flags;
  }

  if (isInactiveGstStatus(record.status)) {
    const since = record.cancellation_date ? ` since ${formatRegisterDate(record.cancellation_date)}` : "";
    flags.push({ level: "danger", message: `${record.status}${since} on the GST register. It cannot be traded under.` });
  }

  const typed = input.businessName?.trim();
  if (typed && !namesOverlap(typed, [record.legal_name, record.trade_name])) {
    flags.push({
      level: "warning",
      message: "The registered name has nothing in common with the business name they typed. Ask them to explain."
    });
  }

  // The GSTIN's own state is its first two digits by construction; the
  // register's state_code is preferred when present.
  const gstinState = record.state_code?.padStart(2, "0") ?? record.gstin.slice(0, 2);
  const pickupCode = stateCodeFromName(input.pickupState ?? null);
  if (pickupCode && gstinState && pickupCode !== gstinState) {
    const registered = stateNameFromCode(gstinState) ?? `state ${gstinState}`;
    const pickup = stateNameFromCode(pickupCode) ?? input.pickupState;
    flags.push({
      level: "warning",
      message: `GSTIN is registered in ${registered}, but the pickup address is in ${pickup}. Shipping from ${pickup} needs a GST registration (or an additional place of business) there.`
    });
  }

  if (record.block_status && !/^unblock/i.test(record.block_status)) {
    flags.push({ level: "warning", message: `E-way bill status on the register: ${record.block_status}.` });
  }

  return flags;
}

/** "2017-07-01" → "1 Jul 2017". Falls back to the raw string. */
export function formatRegisterDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${months[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

// Words that say what KIND of business it is, not WHICH one. Two names sharing
// only "Enterprises" or "Private Limited" have nothing in common.
const GENERIC_WORDS = new Set([
  "PVT", "PRIVATE", "LTD", "LIMITED", "LLP", "CO", "COMPANY", "CORP", "CORPORATION", "INC",
  "M", "S", "MS", "THE", "AND", "OF", "SHRI", "SRI", "SMT", "MR", "MRS",
  "ENTERPRISE", "ENTERPRISES", "TRADER", "TRADERS", "TRADING", "STORE", "STORES", "SHOP",
  "INDUSTRIES", "INDUSTRY", "INDIA", "INTERNATIONAL", "AGENCY", "AGENCIES", "SERVICES",
  "SOLUTIONS", "VENTURES", "GROUP", "HOUSE", "MART", "CENTRE", "CENTER", "BROTHERS", "BROS", "SONS"
]);

function words(name: string): string[] {
  return name.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

/**
 * The words worth comparing in a name: its distinctive words, plus each pair
 * of neighbouring words run together — sellers type "AL AMIN" as "ALAMIN"
 * (seen on the first live check), and the register is no more consistent.
 * A pair of two generic words ("PRIVATE LIMITED") is still generic.
 */
function nameTokens(name: string): string[] {
  const ws = words(name);
  const out = ws.filter(t => t.length >= 3 && !GENERIC_WORDS.has(t));
  for (let i = 0; i < ws.length - 1; i++) {
    const joined = ws[i] + ws[i + 1];
    if (joined.length >= 5 && !(GENERIC_WORDS.has(ws[i]) && GENERIC_WORDS.has(ws[i + 1]))) out.push(joined);
  }
  return out;
}

/**
 * Same word, give or take how it was typed: exact; one a prefix of the other
 * ("DRESSES" / "DRESSESSS", shorter at least 4 letters); or one letter off
 * ("TARA" / "TARRA" once long enough that a single letter is a typo, not a
 * different name).
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return true;
  return s.length >= 5 && l.length - s.length <= 1 && withinOneEdit(s, l);
}

/** Levenshtein distance ≤ 1, for `s` no longer than `l`. */
function withinOneEdit(s: string, l: string): boolean {
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < s.length && j < l.length) {
    if (s[i] === l[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    // Same length: a substitution. Longer by one: an insertion in `l`.
    if (s.length === l.length) i++;
    j++;
  }
  return edits + (l.length - j) + (s.length - i) <= 1;
}

/** True when any distinctive word of `typed` matches one in the register's names. */
function namesOverlap(typed: string, registered: Array<string | null>): boolean {
  const theirs = registered.flatMap(n => (n ? nameTokens(n) : []));
  const mine = nameTokens(typed);
  // Nothing distinctive on one side (e.g. typed "Traders"): nothing to compare,
  // so no flag — a warning nobody can act on is noise.
  if (mine.length === 0 || theirs.length === 0) return true;
  return mine.some(m => theirs.some(t => sameWord(m, t)));
}
