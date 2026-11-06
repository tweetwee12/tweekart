import { addMonths, istToday, periodOf, type Period } from "@/lib/gst/compliance";
import type { TcsScope } from "@/features/admin/server/tcsLedger";

/**
 * URL state for the TCS ledger, shared by the page and its CSV export so the
 * download is always exactly what is on screen. Whitelisted: anything else
 * falls back to the default (last month, delivered basis, everyone).
 */
export type TcsQuery = { period: Period; scope: TcsScope; seller: string | null; pos: string | null };

export function parseTcsQuery(sp: Record<string, string | string[] | undefined>, now = new Date()): TcsQuery {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const fallback = addMonths(periodOf(istToday(now)), -1);
  const y = Math.trunc(Number(one("y")));
  const m = Math.trunc(Number(one("m")));
  const period = y >= 2017 && y <= 2100 && m >= 1 && m <= 12 ? { year: y, month: m } : fallback;
  const scope: TcsScope = one("scope") === "placed" ? "placed" : "delivered";
  const sellerRaw = one("seller") ?? "";
  const seller = /^[0-9a-f-]{36}$/i.test(sellerRaw) ? sellerRaw : null;
  const posRaw = one("pos") ?? "";
  const pos = /^\d{2}$/.test(posRaw) || posRaw === "unmapped" ? posRaw : null;
  return { period, scope, seller, pos };
}

export function tcsQueryString(q: Partial<TcsQuery> & { period: Period }): string {
  const sp = new URLSearchParams({ y: String(q.period.year), m: String(q.period.month) });
  if (q.scope && q.scope !== "delivered") sp.set("scope", q.scope);
  if (q.seller) sp.set("seller", q.seller);
  if (q.pos) sp.set("pos", q.pos);
  return sp.toString();
}
