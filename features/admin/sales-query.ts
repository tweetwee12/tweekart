// Admin → Sales: the page's state, as it lives in the URL. Client-safe (no
// server-only) so the page, the API routes and the filter controls parse it
// the same way. Every value is whitelisted here; the SQL functions receive
// nothing a URL could inject.

export const SALES_PRESETS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last_7", label: "Last 7 days" },
  { value: "last_30", label: "Last 30 days" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "custom", label: "Custom range" }
] as const;
export type SalesPreset = (typeof SALES_PRESETS)[number]["value"];

export const SALES_TABS = [
  { value: "overview", label: "Overview" },
  { value: "transactions", label: "Transactions" },
  { value: "execution", label: "Execution sheet" },
  { value: "sellers", label: "Seller sales" },
  { value: "products", label: "Product performance" },
  { value: "categories", label: "Categories & brands" },
  { value: "b2b", label: "B2B sales" },
  { value: "agents", label: "Agent sales" }
] as const;
export type SalesTab = (typeof SALES_TABS)[number]["value"];

export type SalesGrain = "day" | "week" | "month";

export const ORDER_STATUSES = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled", "rejected"] as const;
export const PAYMENT_STATUSES = ["pending", "paid", "failed", "partially_refunded", "refunded"] as const;
export const PAYMENT_METHODS = [
  { value: "razorpay", label: "Razorpay" },
  { value: "cod", label: "COD" },
  { value: "bank_transfer", label: "Bank transfer" }
] as const;
export const REFUND_STATUSES = [
  { value: "none", label: "No refund" },
  { value: "partial", label: "Partly refunded" },
  { value: "full", label: "Fully refunded" }
] as const;

/** Sort keys each table accepts — anything else falls back to the default. */
export const SORTS: Record<"transactions" | "sellers" | "products", readonly string[]> = {
  transactions: ["sold_at", "order_no", "gross", "net", "commission", "seller_earnings", "refund", "qty"],
  sellers: ["gross", "orders", "units", "net", "commission", "seller_earnings", "refunds", "paid", "pending_payout"],
  products: ["units", "gross", "net", "asp", "refunded_units"]
};

export const PAGE_SIZE = 25;

export type SalesFilters = {
  channel?: "b2c" | "b2b";
  seller_id?: string;
  category_id?: string;
  brand_id?: string;
  condition?: "new" | "refurbished";
  payment_method?: string;
  payment_status?: string;
  order_status?: string;
  refund_status?: string;
  q?: string;
};

export type SalesQuery = {
  preset: SalesPreset;
  /** Inclusive calendar dates in India time, YYYY-MM-DD. */
  fromDate: string;
  toDate: string;
  tab: SalesTab;
  grain: SalesGrain;
  grainExplicit: boolean;
  filters: SalesFilters;
  sort: string;
  dir: "asc" | "desc";
  page: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IST_OFFSET_MS = 330 * 60 * 1000; // India has no daylight saving.

/** Today's date in India. */
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

function validDate(s: string | undefined): s is string {
  return !!s && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function resolvePreset(preset: SalesPreset, from?: string, to?: string): { fromDate: string; toDate: string } {
  const today = istToday();
  switch (preset) {
    case "today":
      return { fromDate: today, toDate: today };
    case "yesterday":
      return { fromDate: addDays(today, -1), toDate: addDays(today, -1) };
    case "last_7":
      return { fromDate: addDays(today, -6), toDate: today };
    case "this_month":
      return { fromDate: `${today.slice(0, 7)}-01`, toDate: today };
    case "last_month": {
      const firstThis = `${today.slice(0, 7)}-01`;
      const lastPrev = addDays(firstThis, -1);
      return { fromDate: `${lastPrev.slice(0, 7)}-01`, toDate: lastPrev };
    }
    case "custom": {
      let f = validDate(from) ? from : addDays(today, -29);
      let t = validDate(to) ? to : today;
      if (f > t) [f, t] = [t, f];
      // A year and a bit is plenty for one screen, and bounds the work.
      if (daysBetween(f, t) > 731) f = addDays(t, -731);
      return { fromDate: f, toDate: t };
    }
    default:
      return { fromDate: addDays(today, -29), toDate: today };
  }
}

function pick<T extends string>(v: string | undefined, allowed: readonly T[]): T | undefined {
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

/** Letters, digits and the punctuation of emails, phones and order numbers — no LIKE wildcards. */
export function cleanSearch(q: string | undefined): string | undefined {
  const s = (q ?? "").replace(/[^\p{L}\p{N}@.+\- ]/gu, "").trim().slice(0, 80);
  return s || undefined;
}

export type RawParams = Record<string, string | string[] | undefined>;

function one(sp: RawParams, k: string): string | undefined {
  const v = sp[k];
  return Array.isArray(v) ? v[0] : v;
}

export function parseSalesQuery(sp: RawParams): SalesQuery {
  const preset = pick(one(sp, "range"), SALES_PRESETS.map(p => p.value)) ?? "last_30";
  const { fromDate, toDate } = resolvePreset(preset, one(sp, "from"), one(sp, "to"));
  const tab = pick(one(sp, "tab"), SALES_TABS.map(t => t.value)) ?? "overview";
  const explicit = pick(one(sp, "grain"), ["day", "week", "month"] as const);
  const span = daysBetween(fromDate, toDate) + 1;
  const grain: SalesGrain = explicit ?? (span > 120 ? "month" : span > 45 ? "week" : "day");
  const uuid = (k: string) => {
    const v = one(sp, k);
    return v && UUID.test(v) ? v : undefined;
  };
  const filters: SalesFilters = {
    channel: pick(one(sp, "channel"), ["b2c", "b2b"] as const),
    seller_id: uuid("seller"),
    category_id: uuid("category"),
    brand_id: uuid("brand"),
    condition: pick(one(sp, "condition"), ["new", "refurbished"] as const),
    payment_method: pick(one(sp, "pm"), PAYMENT_METHODS.map(m => m.value)),
    payment_status: pick(one(sp, "ps"), PAYMENT_STATUSES),
    order_status: pick(one(sp, "os"), ORDER_STATUSES),
    refund_status: pick(one(sp, "rs"), REFUND_STATUSES.map(r => r.value)),
    q: cleanSearch(one(sp, "q"))
  };
  const sortable = tab === "transactions" || tab === "sellers" || tab === "products" ? SORTS[tab] : [];
  const defaultSort = tab === "transactions" ? "sold_at" : tab === "products" ? "units" : "gross";
  const sort = pick(one(sp, "sort"), sortable) ?? defaultSort;
  const dir = one(sp, "dir") === "asc" ? "asc" : "desc";
  const page = Math.min(Math.max(1, Math.floor(Number(one(sp, "page")) || 1)), 10000);
  return { preset, fromDate, toDate, tab, grain, grainExplicit: !!explicit, filters, sort, dir, page };
}

/** The URL for a query, minus defaults, with overrides applied (undefined removes a key). */
export function salesHref(q: SalesQuery, overrides: Record<string, string | undefined> = {}, base = "/admin/sales"): string {
  const params: Record<string, string | undefined> = {
    range: q.preset === "last_30" ? undefined : q.preset,
    from: q.preset === "custom" ? q.fromDate : undefined,
    to: q.preset === "custom" ? q.toDate : undefined,
    tab: q.tab === "overview" ? undefined : q.tab,
    grain: q.grainExplicit ? q.grain : undefined,
    channel: q.filters.channel,
    seller: q.filters.seller_id,
    category: q.filters.category_id,
    brand: q.filters.brand_id,
    condition: q.filters.condition,
    pm: q.filters.payment_method,
    ps: q.filters.payment_status,
    os: q.filters.order_status,
    rs: q.filters.refund_status,
    q: q.filters.q,
    // Sort keys are per table, so they do not follow you to another tab.
    sort: "tab" in overrides ? undefined : q.sort,
    dir: "tab" in overrides || q.dir === "desc" ? undefined : "asc",
    page: q.page > 1 ? String(q.page) : undefined,
    ...overrides
  };
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) usp.set(k, v);
  const s = usp.toString();
  return s ? `${base}?${s}` : base;
}

export function activeFilterCount(f: SalesFilters): number {
  return Object.values(f).filter(Boolean).length;
}

export const STATUS_LABEL: Record<string, string> = {
  placed: "Placed",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  rejected: "Rejected",
  pending_payment: "Awaiting payment",
  pending: "Pending",
  paid: "Paid",
  failed: "Failed",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
  unsettled: "Unsettled",
  payable: "Payable",
  partially_settled: "Partly settled",
  adjusted: "Adjusted",
  razorpay: "Razorpay",
  cod: "COD",
  bank_transfer: "Bank transfer"
};
