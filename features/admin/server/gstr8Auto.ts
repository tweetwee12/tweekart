import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MONTHS, type Gstr8Draft } from "@/lib/gstr8/types";
import { collectorGstin } from "./gstr8";
import { loadDraft, prefillFromOrders, saveDraft } from "./gstr8Draft";
import { isGstr8PeriodLocked } from "./gstFilings";
import { validateDraft } from "@/lib/gstr8/validate";

/**
 * Prepare a month's GSTR-8 draft without anybody pressing a button.
 *
 * The return is due on the 10th. Left to a person, Table 3 gets filled some
 * time in those ten days, or doesn't. This runs on the 1st and has the draft
 * waiting, so the month's work is review rather than data entry.
 *
 * WHAT IT WILL NOT DO
 * It never overwrites a draft somebody has touched. A draft with any rows in
 * it is somebody's work in progress — they may have corrected a POS, added a
 * 3.1 UNRD line, or deliberately dropped a row — and an automatic job that
 * replaces that at 2am is worse than no automatic job at all. It fills only
 * where the period is genuinely empty.
 *
 * It also does not generate the JSON or file anything. Filing is a person's
 * decision, on the portal, and the blockers this reports are exactly the
 * reasons a month may not be fileable yet.
 */

export type Gstr8AutoResult = {
  fy: string;
  month: string;
  /** "filled" | "skipped_existing" | "skipped_locked" | "no_rows" | "no_collector_gstin" | "failed" */
  status: string;
  rows: number;
  /** Rows the derivation could not offer; they stay flagged on /admin/gst. */
  skipped: number;
  /** Validation errors on the draft as left. Non-zero means it cannot be filed. */
  errors: number;
  reason?: string;
};

/** The period a return filed today covers: the month just gone. */
export function previousPeriod(now = new Date()): { fy: string; month: string; year: number; monthIndex: number } {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const monthIndex = d.getUTCMonth();
  const year = d.getUTCFullYear();
  // April–December sit in the financial year's first calendar year.
  const startYear = monthIndex >= 3 ? year : year - 1;
  const fy = `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
  return { fy, month: MONTHS[monthIndex], year, monthIndex };
}

export async function prepareMonthlyDraft(now = new Date()): Promise<Gstr8AutoResult> {
  const { fy, month } = previousPeriod(now);
  const base: Gstr8AutoResult = { fy, month, status: "failed", rows: 0, skipped: 0, errors: 0 };

  if (!collectorGstin()) {
    // Drafts are keyed on the operator's GSTIN, so without one there is no
    // period to write to. Reported rather than thrown: this is a configuration
    // gap, and the cron log is where someone will notice it.
    return { ...base, status: "no_collector_gstin" };
  }

  // A month recorded as filed (migration 105) is frozen — the database would
  // refuse the write anyway; saying so here keeps the cron log readable.
  if (await isGstr8PeriodLocked(collectorGstin()!, fy, month)) {
    return { ...base, status: "skipped_locked" };
  }

  const existing = await loadDraft(fy, month);
  const touched =
    existing.tcs.length > 0 ||
    existing.unrd.length > 0 ||
    existing.amend.length > 0 ||
    existing.amendUnrd.length > 0;
  if (touched) {
    return {
      ...base,
      status: "skipped_existing",
      rows: existing.tcs.length,
      errors: validateDraft(existing).errorCount
    };
  }

  const { rows, unrd, skipped } = await prefillFromOrders(fy, month);
  if (rows.length + unrd.length === 0) return { ...base, status: "no_rows", skipped };

  // Table 3.1 too: sellers with no GSTIN, by enrolment number (migration 102).
  const draft: Gstr8Draft = { ...existing, tcs: rows, unrd };
  // No user id: this was not a person. `updated_by` stays null, which is how
  // the record says so.
  const saved = await saveDraft(draft, ADMIN_SYSTEM_ACTOR);
  if (!saved.ok) return { ...base, status: "failed", reason: saved.reason, rows: rows.length, skipped };

  return {
    fy,
    month,
    status: "filled",
    rows: rows.length,
    skipped,
    errors: validateDraft(draft).errorCount
  };
}

/**
 * `updated_by` is a uuid column and there is no user behind a cron run. The
 * nil uuid is the marker for "the system did this", rather than borrowing an
 * admin's id and making the audit trail lie about who prepared a tax return.
 */
const ADMIN_SYSTEM_ACTOR = "00000000-0000-0000-0000-000000000000";

/** Written to `audit_logs` so the run is visible next to everything else. */
export async function recordAutoRun(result: Gstr8AutoResult): Promise<void> {
  const sb = supabaseAdmin();
  const { error } = await sb.from("audit_logs").insert({
    actor_user_id: null,
    entity_type: "gstr8_export",
    entity_id: null,
    action: "export",
    payload: { source: "cron", ...result }
  });
  if (error) console.error("[gstr8] could not record the automatic run:", error);
}
