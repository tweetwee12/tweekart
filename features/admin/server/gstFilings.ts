import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  ARN_RE,
  CIN_RE,
  CPIN_RE,
  GSTIN_RE,
  comparePeriods,
  isYmd,
  istToday,
  normaliseCode,
  periodFromFyMonth,
  round2,
  type Period
} from "@/lib/gst/compliance";
import { getGstr8Working, type Gstr8Working } from "./gstr8";

/**
 * Returns filed and tax paid (migration 105): the record of what went to the
 * GST portal, next to what the working sheet derives.
 *
 * Every read tolerates the tables being absent, so a deploy that lands before
 * the migration shows "not set up yet" instead of a broken page — the same
 * rule the GST-per-line code follows.
 */

export type GstFiling = {
  id: string;
  return_type: "GSTR-8";
  state_code: string;
  gstin: string;
  period_year: number;
  period_month: number;
  arn: string;
  filed_on: string;
  filed_net: number;
  filed_igst: number;
  filed_cgst: number;
  filed_sgst: number;
  generated: GeneratedFigures | Record<string, never>;
  note: string | null;
  locked_at: string | null;
  unlocked_at: string | null;
  unlock_reason: string | null;
  filed_by: string;
  created_at: string;
  updated_at: string;
};

export type GstChallan = {
  id: string;
  state_code: string;
  gstin: string;
  period_year: number;
  period_month: number;
  cpin: string;
  cin: string | null;
  bank_ref: string | null;
  deposited_on: string;
  tax_igst: number;
  tax_cgst: number;
  tax_sgst: number;
  interest: number;
  late_fee: number;
  note: string | null;
  created_at: string;
};

/** What the working sheet says for one TCS registration state in one month. */
export type GeneratedFigures = {
  state_code: string;
  rows: number;
  blocked_rows: number;
  net: number;
  /** Σ of each row's positive net × the period's rate: what is owed, whether or not the heads could be split. */
  tcs: number;
  igst: number;
  cgst: number;
  sgst: number;
  rate: number;
  computed_at: string;
};

export type FilingsData =
  | { available: true; filings: GstFiling[]; challans: GstChallan[] }
  | { available: false; filings: []; challans: [] };

const NUMERIC_FILING = ["filed_net", "filed_igst", "filed_cgst", "filed_sgst"] as const;
const NUMERIC_CHALLAN = ["tax_igst", "tax_cgst", "tax_sgst", "interest", "late_fee"] as const;

export function isMissingRelation(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /does not exist|could not find the table/i.test(err.message ?? "");
}

export async function listFilingsAndChallans(): Promise<FilingsData> {
  const sb = supabaseAdmin();
  const [{ data: f, error: fErr }, { data: c, error: cErr }] = await Promise.all([
    sb.from("gst_filings").select("*").order("period_year", { ascending: false }).order("period_month", { ascending: false }),
    sb.from("gst_challans").select("*").order("deposited_on", { ascending: false })
  ]);
  if (isMissingRelation(fErr) || isMissingRelation(cErr)) return { available: false, filings: [], challans: [] };
  if (fErr) throw fErr;
  if (cErr) throw cErr;
  return {
    available: true,
    filings: ((f ?? []) as Record<string, unknown>[]).map(r => numeric(r, NUMERIC_FILING) as unknown as GstFiling),
    challans: ((c ?? []) as Record<string, unknown>[]).map(r => numeric(r, NUMERIC_CHALLAN) as unknown as GstChallan)
  };
}

/**
 * Whether the GSTR-8 draft for (operator GSTIN, FY, month) is frozen by a
 * recorded filing. The database refuses the write anyway (trigger in 105);
 * asking first lets the app say why in words rather than surface an exception.
 */
export async function isGstr8PeriodLocked(gstin: string, fy: string, month: string): Promise<boolean> {
  const period = periodFromFyMonth(fy, month);
  const state = gstin.trim().toUpperCase().slice(0, 2);
  if (!period || !/^\d{2}$/.test(state)) return false;
  const { data, error } = await supabaseAdmin()
    .from("gst_filings")
    .select("id")
    .eq("return_type", "GSTR-8")
    .eq("state_code", state)
    .eq("period_year", period.year)
    .eq("period_month", period.month)
    .not("locked_at", "is", null)
    .limit(1);
  if (isMissingRelation(error)) return false;
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** The working sheet's figures for the sellers registered in one state. */
export function generatedForState(working: Gstr8Working, stateCode: string, now = new Date()): GeneratedFigures {
  const rows = working.rows.filter(r => r.gstin?.slice(0, 2) === stateCode);
  const net = round2(rows.reduce((s, r) => s + r.net, 0));
  return {
    state_code: stateCode,
    rows: rows.length,
    blocked_rows: rows.filter(r => r.blockers.length > 0).length,
    net,
    // Per row, then summed: TCS is owed on each (GSTIN, POS) row's own net, and
    // a row whose returns outrun its supplies carries none — it does not
    // cancel another seller's TCS in the same state.
    tcs: round2(rows.reduce((t, r) => t + (r.net > 0 ? round2(r.net * working.rate) : 0), 0)),
    igst: round2(rows.reduce((s, r) => s + r.igst, 0)),
    cgst: round2(rows.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(rows.reduce((s, r) => s + r.sgst, 0)),
    rate: working.rate,
    computed_at: now.toISOString()
  };
}

// --- Input -----------------------------------------------------------------

type Ok<T> = { ok: true; value: T };
type Bad = { ok: false; reason: string; field?: string };

export type FilingInput = {
  gstin: string;
  state_code: string;
  period: Period;
  arn: string;
  filed_on: string;
  filed_net: number;
  filed_igst: number;
  filed_cgst: number;
  filed_sgst: number;
  note: string | null;
};

export type ChallanInput = {
  gstin: string;
  state_code: string;
  period: Period;
  cpin: string;
  cin: string | null;
  bank_ref: string | null;
  deposited_on: string;
  tax_igst: number;
  tax_cgst: number;
  tax_sgst: number;
  interest: number;
  late_fee: number;
  note: string | null;
};

function money(v: unknown, field: string): Ok<number> | Bad {
  if (v === undefined || v === null || v === "") return { ok: true, value: 0 };
  const n = Number(String(v).replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return { ok: false, reason: "bad_amount", field };
  return { ok: true, value: round2(n) };
}

function period(year: unknown, month: unknown, today: string): Ok<Period> | Bad {
  const p = { year: Math.trunc(Number(year)), month: Math.trunc(Number(month)) };
  if (!(p.year >= 2017 && p.year <= 2100 && p.month >= 1 && p.month <= 12)) return { ok: false, reason: "bad_period" };
  // A return for a month still running cannot have been filed yet.
  const current = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  if (comparePeriods(p, current) >= 0) return { ok: false, reason: "period_not_over" };
  return { ok: true, value: p };
}

function registration(gstinRaw: unknown): Ok<{ gstin: string; state_code: string }> | Bad {
  const gstin = normaliseCode(gstinRaw);
  if (!GSTIN_RE.test(gstin)) return { ok: false, reason: "bad_gstin", field: "gstin" };
  return { ok: true, value: { gstin, state_code: gstin.slice(0, 2) } };
}

function note(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, 2000) : null;
}

export function parseFilingInput(body: Record<string, unknown>, now = new Date()): Ok<FilingInput> | Bad {
  const today = istToday(now);
  const reg = registration(body.gstin);
  if (!reg.ok) return reg;
  const p = period(body.period_year, body.period_month, today);
  if (!p.ok) return p;
  const arn = normaliseCode(body.arn);
  if (!ARN_RE.test(arn)) return { ok: false, reason: "bad_arn", field: "arn" };
  const filedOn = String(body.filed_on ?? "");
  if (!isYmd(filedOn)) return { ok: false, reason: "bad_date", field: "filed_on" };
  if (filedOn > today) return { ok: false, reason: "date_in_future", field: "filed_on" };
  const amounts: Record<string, number> = {};
  for (const k of ["filed_net", "filed_igst", "filed_cgst", "filed_sgst"] as const) {
    const m = money(body[k], k);
    if (!m.ok) return m;
    amounts[k] = m.value;
  }
  if (amounts.filed_cgst !== amounts.filed_sgst) return { ok: false, reason: "cgst_sgst_unequal", field: "filed_sgst" };
  return {
    ok: true,
    value: {
      ...reg.value,
      period: p.value,
      arn,
      filed_on: filedOn,
      filed_net: amounts.filed_net,
      filed_igst: amounts.filed_igst,
      filed_cgst: amounts.filed_cgst,
      filed_sgst: amounts.filed_sgst,
      note: note(body.note)
    }
  };
}

export function parseChallanInput(body: Record<string, unknown>, now = new Date()): Ok<ChallanInput> | Bad {
  const today = istToday(now);
  const reg = registration(body.gstin);
  if (!reg.ok) return reg;
  const p = period(body.period_year, body.period_month, today);
  if (!p.ok) return p;
  const cpin = normaliseCode(body.cpin);
  if (!CPIN_RE.test(cpin)) return { ok: false, reason: "bad_cpin", field: "cpin" };
  const cinRaw = normaliseCode(body.cin);
  if (cinRaw && !CIN_RE.test(cinRaw)) return { ok: false, reason: "bad_cin", field: "cin" };
  const deposited = String(body.deposited_on ?? "");
  if (!isYmd(deposited)) return { ok: false, reason: "bad_date", field: "deposited_on" };
  if (deposited > today) return { ok: false, reason: "date_in_future", field: "deposited_on" };
  const amounts: Record<string, number> = {};
  for (const k of NUMERIC_CHALLAN) {
    const m = money(body[k], k);
    if (!m.ok) return m;
    amounts[k] = m.value;
  }
  if (Object.values(amounts).every(v => v === 0)) return { ok: false, reason: "empty_challan" };
  const bankRef = String(body.bank_ref ?? "").trim().slice(0, 40) || null;
  return {
    ok: true,
    value: {
      ...reg.value,
      period: p.value,
      cpin,
      cin: cinRaw || null,
      bank_ref: bankRef,
      deposited_on: deposited,
      tax_igst: amounts.tax_igst,
      tax_cgst: amounts.tax_cgst,
      tax_sgst: amounts.tax_sgst,
      interest: amounts.interest,
      late_fee: amounts.late_fee,
      note: note(body.note)
    }
  };
}

// --- Writes ----------------------------------------------------------------

export type WriteResult<T> = { ok: true; row: T; previous?: T | null } | { ok: false; reason: string };

/**
 * Record a filed return and lock its period. The working sheet's figures at
 * this moment are stored beside what was filed, so the page can later show
 * both "what we filed" and "what the orders said when we filed it".
 *
 * A period already recorded is refused unless `replace` is set — correcting a
 * mistyped ARN is legitimate, quietly overwriting a filing is not. The caller
 * audit-logs the previous row.
 */
export async function recordFiling(
  adminId: string,
  input: FilingInput,
  opts: { replace?: boolean } = {}
): Promise<WriteResult<GstFiling>> {
  const sb = supabaseAdmin();
  const { data: existing, error: exErr } = await sb
    .from("gst_filings")
    .select("*")
    .eq("return_type", "GSTR-8")
    .eq("state_code", input.state_code)
    .eq("period_year", input.period.year)
    .eq("period_month", input.period.month)
    .maybeSingle();
  if (isMissingRelation(exErr)) return { ok: false, reason: "not_set_up" };
  if (exErr) throw exErr;
  if (existing && !opts.replace) return { ok: false, reason: "already_recorded" };

  const working = await getGstr8Working(input.period.year, input.period.month);
  const now = new Date();
  const row = {
    return_type: "GSTR-8",
    state_code: input.state_code,
    gstin: input.gstin,
    period_year: input.period.year,
    period_month: input.period.month,
    arn: input.arn,
    filed_on: input.filed_on,
    filed_net: input.filed_net,
    filed_igst: input.filed_igst,
    filed_cgst: input.filed_cgst,
    filed_sgst: input.filed_sgst,
    generated: generatedForState(working, input.state_code, now),
    note: input.note,
    locked_at: now.toISOString(),
    locked_by: adminId,
    unlocked_at: null,
    unlocked_by: null,
    unlock_reason: null,
    filed_by: adminId,
    updated_at: now.toISOString()
  };
  const query = existing
    ? sb.from("gst_filings").update(row).eq("id", (existing as { id: string }).id)
    : sb.from("gst_filings").insert(row);
  const { data, error } = await query.select("*").single();
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "already_recorded" };
    throw error;
  }
  return {
    ok: true,
    row: numeric(data as Record<string, unknown>, NUMERIC_FILING) as unknown as GstFiling,
    previous: existing ? (numeric(existing as Record<string, unknown>, NUMERIC_FILING) as unknown as GstFiling) : null
  };
}

/** Unlock (with a reason) or lock again. */
export async function setFilingLock(
  adminId: string,
  id: string,
  locked: boolean,
  reason: string | null
): Promise<WriteResult<GstFiling>> {
  if (!locked && (!reason || reason.trim().length < 5)) return { ok: false, reason: "reason_required" };
  const now = new Date().toISOString();
  const patch = locked
    ? { locked_at: now, locked_by: adminId, updated_at: now }
    : { locked_at: null, unlocked_at: now, unlocked_by: adminId, unlock_reason: reason!.trim().slice(0, 1000), updated_at: now };
  const { data, error } = await supabaseAdmin().from("gst_filings").update(patch).eq("id", id).select("*").maybeSingle();
  if (isMissingRelation(error)) return { ok: false, reason: "not_set_up" };
  if (error) throw error;
  if (!data) return { ok: false, reason: "not_found" };
  return { ok: true, row: numeric(data as Record<string, unknown>, NUMERIC_FILING) as unknown as GstFiling };
}

export async function addChallan(adminId: string, input: ChallanInput): Promise<WriteResult<GstChallan>> {
  const { data, error } = await supabaseAdmin()
    .from("gst_challans")
    .insert({
      state_code: input.state_code,
      gstin: input.gstin,
      period_year: input.period.year,
      period_month: input.period.month,
      cpin: input.cpin,
      cin: input.cin,
      bank_ref: input.bank_ref,
      deposited_on: input.deposited_on,
      tax_igst: input.tax_igst,
      tax_cgst: input.tax_cgst,
      tax_sgst: input.tax_sgst,
      interest: input.interest,
      late_fee: input.late_fee,
      note: input.note,
      created_by: adminId
    })
    .select("*")
    .single();
  if (isMissingRelation(error)) return { ok: false, reason: "not_set_up" };
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "duplicate_cpin" };
    throw error;
  }
  return { ok: true, row: numeric(data as Record<string, unknown>, NUMERIC_CHALLAN) as unknown as GstChallan };
}

/** Remove a challan keyed in by mistake. Returns the row, for the audit log. */
export async function deleteChallan(id: string): Promise<WriteResult<GstChallan>> {
  const { data, error } = await supabaseAdmin().from("gst_challans").delete().eq("id", id).select("*").maybeSingle();
  if (isMissingRelation(error)) return { ok: false, reason: "not_set_up" };
  if (error) throw error;
  if (!data) return { ok: false, reason: "not_found" };
  return { ok: true, row: numeric(data as Record<string, unknown>, NUMERIC_CHALLAN) as unknown as GstChallan };
}

/** numeric columns arrive from PostgREST as strings. */
function numeric(row: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out = { ...row };
  for (const k of keys) out[k] = Number(out[k] ?? 0);
  return out;
}
