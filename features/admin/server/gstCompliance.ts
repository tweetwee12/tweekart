import "server-only";
import {
  GST_TRACKING_FROM,
  addMonths,
  comparePeriods,
  filingState,
  gstr8DueDate,
  istToday,
  periodKey,
  periodOf,
  periodsBetween,
  round2,
  upcomingDeadlines,
  type Deadline,
  type FilingState,
  type Period
} from "@/lib/gst/compliance";
import { stateCodeFromGstin, stateNameFromCode } from "@/lib/gst-state-codes";
import { collectorGstin, getGstReadiness, getGstr8Working, type GstReadiness, type Gstr8Working } from "./gstr8";
import { generatedForState, listFilingsAndChallans, type GeneratedFigures, type GstChallan, type GstFiling } from "./gstFilings";
import { getSellerGstRegister, summariseSellerRegister } from "./gstSellers";
import { getProductTaxCheck } from "./gstProducts";
import { getFinanceSettings, type FinanceSettings } from "@/features/finance/server";
import { TCS_RATE_CURRENT } from "@/lib/tcs";
import { countOpenDisputes } from "@/features/seller/gstDisputes";

/**
 * The GST compliance dashboard: what is owed, what is due when, what has been
 * filed and paid, and what needs fixing before the next return.
 *
 * Every figure comes from the same functions the detail pages use — the GSTR-8
 * working sheet, the filings/challans record, the seller register, the product
 * tax check — so the dashboard can never disagree with the page it links to.
 */

/** How many months back the filing grid looks. */
const MAX_MONTHS = 12;

export type PeriodStateStatus = {
  period: Period;
  state_code: string;
  state_name: string;
  due: string;
  generated: GeneratedFigures;
  filing: GstFiling | null;
  challans: GstChallan[];
  /** Tax deposited by challan for this period and state (excluding interest and late fee). */
  deposited: number;
  state: FilingState;
};

export type ComplianceAlert = { level: "danger" | "warning" | "info"; title: string; detail: string; href?: string };

export type ComplianceDashboard = {
  today: string;
  current: Period;
  previous: Period;
  rate: number;
  collectorGstin: string | null;
  /** States in which a TCS registration is known (env, filings, challans). */
  registeredStates: string[];
  /** States holding active sellers with a GSTIN — each needs a TCS registration. */
  supplierStates: string[];
  missingRegistrations: string[];
  filingsAvailable: boolean;
  thisMonth: { byState: GeneratedFigures[]; net: number; tcs: number; unregisteredNet: number };
  lastMonth: { byState: GeneratedFigures[]; net: number; tcs: number };
  grid: PeriodStateStatus[];
  deadlines: Deadline[];
  sellers: ReturnType<typeof summariseSellerRegister>;
  products: { live: number; missingHsnLive: number; notInMaster: number; unratedLive: number; unratedCodes: number };
  readiness: GstReadiness;
  /** Finance → Rates, or null if it could not be read. */
  settings: Pick<FinanceSettings, "product_gst_pct" | "fee_gst_pct" | "tds_pct" | "tds_no_pan_pct" | "tcs_pct"> | null;
  alerts: ComplianceAlert[];
};

function figuresAllStates(working: Gstr8Working): GeneratedFigures[] {
  const states = [...new Set(working.rows.map(r => r.gstin?.slice(0, 2)).filter((s): s is string => !!s && /^\d{2}$/.test(s)))];
  return states.map(s => generatedForState(working, s)).sort((a, b) => b.tcs - a.tcs);
}

export async function getComplianceDashboard(now = new Date()): Promise<ComplianceDashboard> {
  const today = istToday(now);
  const current = periodOf(today);
  const previous = addMonths(current, -1);
  const start = comparePeriods(addMonths(current, -MAX_MONTHS), GST_TRACKING_FROM) > 0 ? addMonths(current, -MAX_MONTHS) : GST_TRACKING_FROM;
  const periods = comparePeriods(current, GST_TRACKING_FROM) >= 0 ? periodsBetween(start, current) : [];

  const [workings, filingsData, register, productCheck, readiness, settings, openDisputes] = await Promise.all([
    Promise.all(periods.map(p => getGstr8Working(p.year, p.month))),
    listFilingsAndChallans(),
    getSellerGstRegister(now),
    getProductTaxCheck(),
    getGstReadiness(),
    getFinanceSettings().catch(err => {
      console.error("[gst-compliance] finance settings unreadable:", (err as Error).message);
      return null;
    }),
    countOpenDisputes()
  ]);
  const workingFor = new Map(periods.map((p, i) => [periodKey(p), workings[i]]));
  const sellers = summariseSellerRegister(register);

  const collector = collectorGstin();
  const registered = new Set<string>();
  const collectorState = stateCodeFromGstin(collector);
  if (collectorState) registered.add(collectorState);
  for (const f of filingsData.filings) registered.add(f.state_code);
  for (const c of filingsData.challans) registered.add(c.state_code);
  const registeredStates = [...registered].sort();
  const missingRegistrations = sellers.supplierStates.filter(s => !registered.has(s));

  // The grid: every closed month since launch, per registration state — plus
  // any state that had TCS-bearing supplies that month, registered or not.
  const grid: PeriodStateStatus[] = [];
  for (const p of periods) {
    if (comparePeriods(p, current) >= 0) continue;
    const working = workingFor.get(periodKey(p))!;
    const states = new Set<string>(registeredStates);
    for (const g of figuresAllStates(working)) if (g.net !== 0) states.add(g.state_code);
    if (states.size === 0 && collectorState) states.add(collectorState);
    for (const s of [...states].sort()) {
      const filing = filingsData.filings.find(f => f.state_code === s && f.period_year === p.year && f.period_month === p.month) ?? null;
      const challans = filingsData.challans.filter(c => c.state_code === s && c.period_year === p.year && c.period_month === p.month);
      const due = gstr8DueDate(p);
      grid.push({
        period: p,
        state_code: s,
        state_name: stateNameFromCode(s) ?? s,
        due,
        generated: generatedForState(working, s, now),
        filing,
        challans,
        deposited: round2(challans.reduce((t, c) => t + c.tax_igst + c.tax_cgst + c.tax_sgst, 0)),
        state: filingState(due, filing?.filed_on ?? null, today)
      });
    }
  }
  grid.sort((a, b) => comparePeriods(b.period, a.period) || a.state_code.localeCompare(b.state_code));

  const thisWorking = workingFor.get(periodKey(current));
  const lastWorking = workingFor.get(periodKey(previous));
  const sum = (list: GeneratedFigures[], k: "net" | "tcs") => round2(list.reduce((t, g) => t + g[k], 0));
  const thisByState = thisWorking ? figuresAllStates(thisWorking) : [];
  const lastByState = lastWorking ? figuresAllStates(lastWorking) : [];

  const unratedLive = productCheck.unrated.reduce((t, c) => t + c.live, 0);

  // --- Alerts: each one is something a person has to do. -------------------
  const alerts: ComplianceAlert[] = [];
  if (!collector) {
    alerts.push({
      level: "danger",
      title: "The platform's TCS GSTIN is not set",
      detail:
        "COMPANY_GSTIN is empty, so the GSTR-8 sheet cannot split tax into IGST or CGST+SGST and every tax column stays blank. Set it in Vercel once the TCS registration (REG-07) is granted.",
      href: "/admin/gst"
    });
  }
  if (missingRegistrations.length) {
    alerts.push({
      level: "danger",
      title: `No TCS registration recorded for ${missingRegistrations.map(s => stateNameFromCode(s) ?? s).join(", ")}`,
      detail:
        "An e-commerce operator must register for TCS in every state where suppliers on the platform are located, and file a GSTR-8 under each. Sellers with a GSTIN are located in these states.",
      href: "/admin/gst/sellers"
    });
  }
  for (const g of grid) {
    if (g.state.kind === "overdue") {
      alerts.push({
        level: "danger",
        title: `GSTR-8 for ${monthYear(g.period)} (${g.state_name}) is ${g.state.days} day${g.state.days === 1 ? "" : "s"} overdue`,
        detail:
          g.generated.net === 0
            ? "A nil return is still due. Late fee runs at ₹200 a day until it is filed."
            : `TCS due ≈ ₹${g.generated.tcs.toLocaleString("en-IN")}. Interest at 18% a year and a late fee of ₹200 a day are running.`,
        href: `/admin/gst/filings?y=${g.period.year}&m=${g.period.month}`
      });
    } else if (g.filing && g.generated.tcs > 0 && g.deposited + 0.5 < g.generated.tcs) {
      alerts.push({
        level: "warning",
        title: `TCS for ${monthYear(g.period)} (${g.state_name}) is filed but not fully paid`,
        detail: `Challans recorded: ₹${g.deposited.toLocaleString("en-IN")} of ≈ ₹${g.generated.tcs.toLocaleString("en-IN")}.`,
        href: `/admin/gst/filings?y=${g.period.year}&m=${g.period.month}`
      });
    }
    if (g.filing && Math.abs(g.filing.filed_net - g.generated.net) >= 1) {
      alerts.push({
        level: "warning",
        title: `Orders no longer match what was filed for ${monthYear(g.period)} (${g.state_name})`,
        detail: `Filed net ₹${g.filing.filed_net.toLocaleString("en-IN")}, orders now say ₹${g.generated.net.toLocaleString("en-IN")}. Returns no longer change a filed month (they count in the month they happen), so this is a delivery recorded or re-dated after filing, or a corrected address or GSTIN. It needs a Table 4 amendment in a later month — ask your CA.`,
        href: `/admin/gst/filings?y=${g.period.year}&m=${g.period.month}`
      });
    }
  }
  if (sellers.inactive) {
    alerts.push({
      level: "danger",
      title: `${sellers.inactive} active seller${sellers.inactive === 1 ? "" : "s"} with a cancelled, suspended or unknown GSTIN`,
      detail: "Their invoices carry a GSTIN the register does not accept. Review them and suspend or correct.",
      href: "/admin/gst/sellers?f=problems"
    });
  }
  if (sellers.shared) {
    alerts.push({
      level: "danger",
      title: `${sellers.shared} seller accounts share a GSTIN`,
      detail: "Their supplies collide on one GSTR-8 row and the portal refuses the upload.",
      href: "/admin/gst/sellers?f=shared"
    });
  }
  if (sellers.noEnrolment) {
    alerts.push({
      level: "warning",
      title: `${sellers.noEnrolment} seller${sellers.noEnrolment === 1 ? "" : "s"} with no GSTIN and no enrolment number`,
      detail: "GSTR-8 Table 3.1 reports unregistered suppliers by their enrolment number; without it their row cannot be filed.",
      href: "/admin/gst/sellers?f=no_enrolment"
    });
  }
  if (sellers.unchecked) {
    alerts.push({
      level: "warning",
      title: `${sellers.unchecked} GSTIN${sellers.unchecked === 1 ? "" : "s"} never checked against the GST register`,
      detail: "Composition sellers are only caught after a check, so some may be selling to other states. Each check costs one lookup credit.",
      href: "/admin/gst/sellers?f=unchecked"
    });
  }
  if (sellers.stateMismatch) {
    alerts.push({
      level: "warning",
      title: `${sellers.stateMismatch} seller${sellers.stateMismatch === 1 ? "" : "s"} ship from a state their GSTIN is not registered in`,
      detail: "Shipping from another state needs a registration or an additional place of business there.",
      href: "/admin/gst/sellers?f=state_mismatch"
    });
  }
  if (productCheck.counts.missingHsnLive) {
    alerts.push({
      level: "warning",
      title: `${productCheck.counts.missingHsnLive} live product${productCheck.counts.missingHsnLive === 1 ? "" : "s"} with no HSN code`,
      detail: "Their invoices print no HSN and their GST falls back to 18%.",
      href: "/admin/gst/products?tab=missing"
    });
  }
  if (productCheck.counts.notInMaster) {
    alerts.push({
      level: "warning",
      title: `${productCheck.counts.notInMaster} product${productCheck.counts.notInMaster === 1 ? "" : "s"} with an HSN code that does not exist`,
      detail: "Fix them in the HSN manager's \"Fix these listings\" tool.",
      href: "/admin/gst/products?tab=invalid"
    });
  }
  if (unratedLive) {
    alerts.push({
      level: "info",
      title: `${unratedLive} live product${unratedLive === 1 ? "" : "s"} on an HSN code with no confirmed GST rate`,
      detail: "They are charged the chapter's typical rate or 18%. Rates load once your CA confirms docs/gst/hsn-rates-proposed.csv.",
      href: "/admin/gst/products?tab=unrated"
    });
  }
  const unmapped = lastWorking?.rows.filter(r => !r.pos_code).length ?? 0;
  if (unmapped) {
    alerts.push({
      level: "warning",
      title: `${unmapped} GSTR-8 row${unmapped === 1 ? "" : "s"} for ${monthYear(previous)} with an unreadable delivery state`,
      detail: "The place of supply cannot be told, so the row cannot be filed. Correct the order's address state.",
      href: `/admin/gst?y=${previous.year}&m=${previous.month}`
    });
  }

  // Parcels are stamped at the statutory rate by the database (lib/tcs.ts and
  // order_consignment_stamp_tcs); Finance → Rates' TCS % only feeds the
  // earnings estimates sellers see. If they differ, those estimates are wrong.
  if (settings && Math.abs(settings.tcs_pct - TCS_RATE_CURRENT * 100) > 0.0001) {
    alerts.push({
      level: "warning",
      title: `Finance → Rates says TCS is ${settings.tcs_pct}%, but parcels are stamped at ${TCS_RATE_CURRENT * 100}%`,
      detail: "The Finance rate only feeds the earnings estimates sellers see, so their estimates disagree with what is withheld. Set it back to the statutory rate.",
      href: "/admin/finance"
    });
  }

  if (openDisputes) {
    alerts.push({
      level: "warning",
      title: `${openDisputes} seller dispute${openDisputes === 1 ? "" : "s"} about TCS waiting for an answer`,
      detail: "Sellers reported a mismatch between what Tweekart withheld or reported and their own records.",
      href: "/admin/gst/reconciliation#disputes"
    });
  }

  const order = { danger: 0, warning: 1, info: 2 } as const;
  alerts.sort((a, b) => order[a.level] - order[b.level]);

  return {
    today,
    current,
    previous,
    rate: (thisWorking ?? lastWorking)?.rate ?? 0.005,
    collectorGstin: collector,
    registeredStates,
    supplierStates: sellers.supplierStates,
    missingRegistrations,
    filingsAvailable: filingsData.available,
    thisMonth: {
      byState: thisByState,
      net: sum(thisByState, "net"),
      tcs: sum(thisByState, "tcs"),
      unregisteredNet: round2((thisWorking?.rows ?? []).filter(r => !r.gstin).reduce((t, r) => t + r.net, 0))
    },
    lastMonth: { byState: lastByState, net: sum(lastByState, "net"), tcs: sum(lastByState, "tcs") },
    grid,
    deadlines: upcomingDeadlines(today),
    sellers,
    products: {
      live: productCheck.counts.live,
      missingHsnLive: productCheck.counts.missingHsnLive,
      notInMaster: productCheck.counts.notInMaster,
      unratedLive,
      unratedCodes: productCheck.unrated.length
    },
    readiness,
    settings: settings
      ? {
          product_gst_pct: settings.product_gst_pct,
          fee_gst_pct: settings.fee_gst_pct,
          tds_pct: settings.tds_pct,
          tds_no_pan_pct: settings.tds_no_pan_pct,
          tcs_pct: settings.tcs_pct
        }
      : null,
    alerts
  };
}

function monthYear(p: Period): string {
  return new Date(Date.UTC(p.year, p.month - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
}
