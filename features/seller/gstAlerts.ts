import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";
import { getCachedGstinRecords } from "@/features/seller/gstin-register";
import { listWarehouses } from "@/features/shipping/warehouses";
import { gstRegisterVerdict, formatRegisterDate } from "@/lib/gst/register";
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";
import { istToday, periodLabel, round2 } from "@/lib/gst/compliance";
import { statementWindow, upcomingSellerDates } from "@/lib/gst/seller-calendar";

/**
 * GST alerts on the seller's dashboard: what they must fix, and what falls due.
 *
 * Every alert is DERIVED from the current state — none is stored or sent —
 * so it disappears by itself once the cause is gone (the GSTIN re-activated,
 * the listing given an HSN code, the date passed). Email can be added on top
 * once an email provider is connected; these are the same messages.
 *
 * Each source is read on its own and a failed read only drops its alert:
 * the dashboard must never break because, say, the disputes table is absent.
 */

export type SellerAlert = {
  id: string;
  level: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href?: string;
  action?: string;
};

const IST_MS = 330 * 60 * 1000;

export async function getSellerGstAlerts(sellerId: string, now = new Date()): Promise<SellerAlert[]> {
  const today = istToday(now);
  const out: SellerAlert[] = [];
  const sb = supabaseAdmin();
  const safe = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      console.error("[seller-gst-alerts]", (e as Error).message);
      return null;
    }
  };

  const scope = (await safe(() => getSellerSupplyScopes([sellerId])))?.get(sellerId) ?? null;
  const gstin = scope?.gstin ?? null;
  const gstinState = gstin ? gstin.slice(0, 2) : null;

  // 1. The GST register says the GSTIN cannot be traded under.
  if (gstin) {
    const rec = (await safe(() => getCachedGstinRecords([gstin])))?.get(gstin);
    if (rec) {
      const verdict = gstRegisterVerdict(rec);
      if (verdict === "inactive") {
        const since = rec.cancellation_date ? ` since ${formatRegisterDate(rec.cancellation_date)}` : "";
        out.push({
          id: "gstin-inactive",
          level: "danger",
          title: `Your GSTIN shows as ${rec.status ?? "inactive"} on the GST register${since}`,
          detail: `Invoices issued under ${gstin} are not valid while it is ${(rec.status ?? "inactive").toLowerCase()}. Get it restored, or contact support to update your GSTIN.`,
          href: "/seller/account",
          action: "Account"
        });
      } else if (verdict === "not_found") {
        out.push({
          id: "gstin-not-found",
          level: "danger",
          title: "Your GSTIN is not on the GST register",
          detail: `The register has no record of ${gstin}. It may be mistyped. Contact support to correct it.`,
          href: "/seller/account",
          action: "Account"
        });
      }
    }
  }

  // 2. Shipping from a state the GSTIN is not registered in.
  const warehouses = await safe(() => listWarehouses(sellerId));
  if (gstinState && warehouses?.items.length) {
    const outside = warehouses.items.filter(w => {
      const code = stateCodeFromName(w.state);
      return code && code !== gstinState;
    });
    if (outside.length) {
      const registered = stateNameFromCode(gstinState) ?? gstinState;
      out.push({
        id: "warehouse-out-of-state",
        level: "danger",
        title: `${outside.length === 1 ? `Your warehouse "${outside[0].label}" is` : `${outside.length} of your warehouses are`} outside ${registered}`,
        detail: `Your GSTIN is registered in ${registered}, so goods may only be sent from ${registered}. Move the address to ${registered}, or register for GST in ${stateNameFromCode(stateCodeFromName(outside[0].state)) ?? outside[0].state} (a separate seller account).`,
        href: "/seller/account",
        action: "Warehouses"
      });
    }
  }

  // 3. Listings whose HSN code is missing or not a real one.
  await safe(async () => {
    const { data, error } = await sb.from("products").select("id, hsn_code").eq("seller_id", sellerId).neq("approval_status", "rejected").limit(2000);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; hsn_code: string | null }[];
    const missing = rows.filter(r => !(r.hsn_code ?? "").replace(/\D/g, "")).length;
    const codes = [...new Set(rows.map(r => (r.hsn_code ?? "").replace(/\D/g, "")).filter(c => c.length >= 2))];
    let invalid = 0;
    if (codes.length) {
      const { data: known, error: kErr } = await sb.from("hsn_codes").select("code").in("code", codes);
      if (kErr) throw kErr;
      const set = new Set(((known ?? []) as { code: string }[]).map(k => k.code));
      invalid = rows.filter(r => {
        const c = (r.hsn_code ?? "").replace(/\D/g, "");
        return c && !set.has(c);
      }).length;
    }
    if (missing + invalid > 0) {
      out.push({
        id: "hsn",
        level: "warning",
        title: `${missing + invalid} listing${missing + invalid === 1 ? "" : "s"} without a valid HSN code`,
        detail: `${missing ? `${missing} ${missing === 1 ? "has" : "have"} none` : ""}${missing && invalid ? "; " : ""}${invalid ? `${invalid} ${invalid === 1 ? "has a code that is" : "have codes that are"} not in the government's HSN list` : ""}. The HSN code decides the GST rate on your invoices — set the right one on each listing.`,
        href: "/seller/products",
        action: "Products"
      });
    }
  });

  // 4. Their own filing dates, when one is within a week.
  const kind = scope?.composition ? "composition" : "regular";
  if (gstin) {
    for (const d of upcomingSellerDates(today, kind)) {
      // GSTR-2B is not filed: it becomes available. Everything else is due.
      const ready = d.id.startsWith("gstr2b");
      const when = d.daysLeft === 0 ? "today" : `in ${d.daysLeft} day${d.daysLeft === 1 ? "" : "s"}`;
      out.push({
        id: d.id,
        level: !ready && d.daysLeft <= 2 ? "warning" : "info",
        title: ready ? `${d.title} — ${d.daysLeft === 0 ? "out today" : `out ${when}`}` : `${d.title} — due ${when}`,
        detail: d.detail,
        href: d.id.startsWith("gstr2b") || d.id.startsWith("gstr1") ? "/seller/gst" : undefined,
        action: d.id.startsWith("gstr2b") || d.id.startsWith("gstr1") ? "GST statement" : undefined
      });
    }
  }

  // 5. Last month's statement, in the first half of the month.
  const period = statementWindow(today);
  if (period) {
    await safe(async () => {
      const from = new Date(Date.UTC(period.year, period.month - 1, 1) - IST_MS).toISOString();
      const to = new Date(Date.UTC(period.year, period.month, 1) - IST_MS).toISOString();
      const { data, error } = await sb
        .from("order_consignments")
        .select("tcs_amount")
        .eq("seller_id", sellerId)
        .eq("status", "delivered")
        .gte("delivered_at", from)
        .lt("delivered_at", to);
      if (error) throw error;
      const rows = (data ?? []) as { tcs_amount: number | string }[];
      if (rows.length === 0) return;
      const tcs = round2(rows.reduce((t, r) => t + Number(r.tcs_amount ?? 0), 0));
      const ym = `${period.year}-${String(period.month).padStart(2, "0")}`;
      out.push({
        id: `statement-${ym}`,
        level: "info",
        title: `Your ${periodLabel(period)} GST statement is ready`,
        detail:
          tcs > 0
            ? `${rows.length} parcel${rows.length === 1 ? "" : "s"} delivered, ₹${tcs.toLocaleString("en-IN", { minimumFractionDigits: 2 })} TCS withheld. Use it for your GSTR-1, and check the TCS against your GSTR-2B.`
            : `${rows.length} parcel${rows.length === 1 ? "" : "s"} delivered. Use it for your GSTR-1.`,
        href: `/seller/gst?month=${ym}`,
        action: "Open statement"
      });
    });
  }

  // 6. Answers to their mismatch reports, for two weeks.
  await safe(async () => {
    const since = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await sb
      .from("gst_disputes")
      .select("case_no, status")
      .eq("seller_id", sellerId)
      .neq("status", "open")
      .gte("resolved_at", since)
      .order("resolved_at", { ascending: false })
      .limit(3);
    if (error) return; // table absent before 108: no alert
    for (const d of (data ?? []) as { case_no: string; status: string }[]) {
      out.push({
        id: `dispute-${d.case_no}`,
        level: "info",
        title: `Tweekart answered your report ${d.case_no} (${d.status === "resolved" ? "resolved" : "not upheld"})`,
        detail: "Read the reply on your GST statement page.",
        href: "/seller/gst",
        action: "Read reply"
      });
    }
  });

  const order = { danger: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
