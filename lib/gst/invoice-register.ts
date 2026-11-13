import type { Gstr1Table } from "@/lib/gst-statement";

/**
 * Admin → GST → Invoice register: every seller's invoices and credit notes in
 * one searchable list (the documents of migration 106, taxed by
 * lib/gst-statement.ts). These are the pure parts — filtering, URL state, and
 * the numbering check — so they are tested without a database.
 */

export type RegisterRow = {
  kind: "invoice" | "credit_note";
  /** Credit note id (for its page); null for an invoice. */
  id: string | null;
  order_id: string | null;
  order_no: string;
  seller_id: string;
  seller_name: string;
  seller_gstin: string | null;
  number: string;
  date: string;
  /** A credit note's invoice. */
  against: string | null;
  cancelled: boolean;
  pos_code: string | null;
  buyer_gstin: string | null;
  gstr1_table: Gstr1Table;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  value: number;
};

export const REGISTER_KINDS = {
  all: "Everything",
  invoice: "Invoices",
  credit_note: "Credit notes",
  cancelled: "Cancelled invoices",
  b2b: "B2B (buyer GSTIN)"
} as const;
export type RegisterKind = keyof typeof REGISTER_KINDS;

export type RegisterQuery = { month: string; kind: RegisterKind; seller: string | null; q: string };

const SEARCH_MAX = 60;

/** This month in India, "YYYY-MM". */
function istMonth(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 7);
}

/** Whitelisted: anything unexpected falls back to the default (this month, everything). */
export function parseRegisterQuery(sp: Record<string, string | string[] | undefined>, now = new Date()): RegisterQuery {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const m = /^(\d{4})-(\d{2})$/.exec(one("month"));
  const month = m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 2017 ? one("month") : istMonth(now);
  const kindRaw = one("kind");
  const kind = (Object.keys(REGISTER_KINDS) as RegisterKind[]).includes(kindRaw as RegisterKind) ? (kindRaw as RegisterKind) : "all";
  const sellerRaw = one("seller");
  const seller = /^[0-9a-f-]{36}$/i.test(sellerRaw) ? sellerRaw : null;
  return { month, kind, seller, q: one("q").trim().slice(0, SEARCH_MAX) };
}

export function registerQueryString(q: RegisterQuery): string {
  const sp = new URLSearchParams({ month: q.month });
  if (q.kind !== "all") sp.set("kind", q.kind);
  if (q.seller) sp.set("seller", q.seller);
  if (q.q) sp.set("q", q.q);
  return sp.toString();
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export function filterRegister(rows: RegisterRow[], q: Pick<RegisterQuery, "kind" | "seller" | "q">): RegisterRow[] {
  const needle = squash(q.q);
  return rows.filter(r => {
    if (q.seller && r.seller_id !== q.seller) return false;
    if (q.kind === "invoice" && r.kind !== "invoice") return false;
    if (q.kind === "credit_note" && r.kind !== "credit_note") return false;
    if (q.kind === "cancelled" && !(r.kind === "invoice" && r.cancelled)) return false;
    if (q.kind === "b2b" && !r.buyer_gstin) return false;
    if (!needle) return true;
    return [r.number, r.order_no, r.buyer_gstin ?? "", r.seller_name, r.against ?? ""].some(f => squash(f).includes(needle));
  });
}

const GAP_LIST_MAX = 50;

export type NumberingGap = { series: string; from: number; to: number; missing: number[]; missing_count?: number };

/**
 * Numbers missing inside each series' run in the list — "TK002/2627/4" and
 * "TK002/2627/7" with nothing between them. Rule 46(b) wants invoices
 * consecutive, and next_seller_document_no() takes them inside the accepting
 * transaction, so a gap means a document went missing or a number was skipped.
 *
 * Only what the list shows can be checked: a month's register cannot see the
 * numbers before its first one. A number squashed to fit 16 characters (no
 * slashes) has no reliable series, so it is left out rather than guessed at.
 */
export function numberingGaps(numbers: string[]): NumberingGap[] {
  const series = new Map<string, Set<number>>();
  for (const n of numbers) {
    const m = /^(.*\/)(\d+)$/.exec(n.trim());
    if (!m) continue;
    const set = series.get(m[1]) ?? new Set<number>();
    set.add(Number(m[2]));
    series.set(m[1], set);
  }
  const out: NumberingGap[] = [];
  for (const [prefix, set] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
    const nums = [...set].sort((a, b) => a - b);
    const from = nums[0];
    const to = nums[nums.length - 1];
    const missingCount = to - from + 1 - nums.length;
    if (missingCount <= 0) continue;
    const missing: number[] = [];
    for (let i = from + 1; i < to && missing.length < GAP_LIST_MAX; i++) if (!set.has(i)) missing.push(i);
    out.push({ series: prefix, from, to, missing, ...(missingCount > missing.length ? { missing_count: missingCount } : {}) });
  }
  return out;
}
