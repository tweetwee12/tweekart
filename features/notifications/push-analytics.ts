import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Push analytics (Admin → Push analytics), counted in Postgres by
 * admin_push_stats() / admin_push_campaign() (migrations 080–081).
 *
 * - "Reached a phone" means FCM accepted it for at least one of the
 *   customer's devices. FCM cannot say whether the phone showed it, so opens
 *   are the engagement number.
 * - Orders are attributed over a window the admin picks: "direct" after a
 *   tap, "assisted" when it reached the phone but was not tapped. Revenue is
 *   net: cancelled or rejected orders and refunded returns are taken out.
 * - The funnel (product view → add to cart → checkout) comes from the app,
 *   which tags those events with the tapped notification for 24 hours.
 */

/** tracked: how many of the sent have a delivery result (sent since 080). */
type Counts = { sent: number; tracked: number; delivered: number; opened: number };
type Orders = { direct_orders: number; assisted_orders: number; net: number; direct_net: number };

export type Attribution = {
  direct_orders: number;
  assisted_orders: number;
  direct_gross: number;
  direct_net: number;
  assisted_net: number;
  /** Orders whose net is below gross: cancelled, rejected or refunded. */
  lost: number;
};

export type Funnel = { product_view: number; add_to_cart: number; checkout_started: number };

export type PushStats = {
  window_hours: number;
  totals: {
    sent: number;
    recipients: number;
    tracked: number;
    no_device: number;
    delivered: number;
    failed_only: number;
    device_sends: number;
    device_failed: number;
    opened: number;
    opened_push: number;
    opened_centre: number;
    read: number;
    median_open_minutes: number | null;
  };
  attribution: Attribution & { gross: number; net: number };
  funnel: Funnel;
  daily: Array<Counts & { day: string; orders: number; revenue: number }>;
  by_type: Array<Counts & Orders & { type: string; category: string; reviews: number | null; last_sent: string }>;
  campaigns: Array<Counts & Orders & { id: string; title: string; image_url: string | null; route: string | null; sent_at: string }>;
  heatmap: Array<{ dow: number; hour: number; sent: number; opened: number }>;
  failures: Array<{ code: string; count: number }>;
  frequency: Array<{ bucket: string; users: number; sent: number; tracked: number; opened: number }>;
  cohorts: Array<Orders & { cohort: "new" | "returning"; users: number; sent: number; tracked: number; opened: number }>;
  devices: {
    devices: number;
    users: number;
    active_30d: number;
    new_in_range: number;
    platforms: Array<{ platform: string; devices: number }>;
    versions: Array<{ version: string; devices: number }>;
  };
  prefs: { offers_off: number; reminders_off: number };
};

export type CampaignVariantStats = {
  variant: string;
  title: string;
  body: string;
  image_url: string | null;
  sent: number;
  tracked: number;
  delivered: number;
  opened: number;
  direct_orders: number;
  net: number;
};

export type CampaignPlanInfo = {
  status: "scheduled" | "sending" | "testing" | "sent" | "cancelled" | "failed";
  phase: "initial" | "winner";
  audience: "all" | "test";
  ab_mode: "none" | "split" | "winner";
  test_percent: number | null;
  winner_after_hours: number | null;
  winner_variant: "A" | "B" | null;
  send_at: string;
  winner_send_at: string | null;
  sent_count: number;
  last_error: string | null;
};

export type CampaignStats = {
  id: string;
  window_hours: number;
  /** Null for campaigns sent before push_campaigns existed (082). */
  plan: CampaignPlanInfo | null;
  variants: CampaignVariantStats[];
  message: { title: string; body: string; image_url: string | null; route: string | null; sent_at: string };
  totals: {
    sent: number;
    tracked: number;
    no_device: number;
    delivered: number;
    failed_only: number;
    opened: number;
    opened_push: number;
    opened_centre: number;
    median_open_minutes: number | null;
  };
  funnel: Funnel;
  attribution: Attribution;
  opens_by_hour: Array<{ hour: number; opened: number }>;
  failures: Array<{ code: string; count: number }>;
};

export const RANGES = [7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];
/** Attribution windows the admin can pick, in hours. 24 h is the default. */
export const WINDOWS = [24, 72, 168] as const;
export type WindowHours = (typeof WINDOWS)[number];

export function parseRange(raw: string | undefined): RangeDays {
  return (RANGES as readonly number[]).includes(Number(raw)) ? (Number(raw) as RangeDays) : 30;
}
export function parseWindow(raw: string | undefined): WindowHours {
  return (WINDOWS as readonly number[]).includes(Number(raw)) ? (Number(raw) as WindowHours) : 24;
}
export function windowLabel(h: number): string {
  return h % 24 === 0 && h > 24 ? `${h / 24} days` : `${h} hours`;
}

export async function getPushStats(days: RangeDays, windowHours: WindowHours): Promise<PushStats> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabaseAdmin().rpc("admin_push_stats", { p_since: since, p_window_hours: windowHours });
  if (error) throw new Error(`admin_push_stats failed: ${error.message}`);
  return data as PushStats;
}

export async function getCampaignStats(id: string, windowHours: WindowHours): Promise<CampaignStats | null> {
  const { data, error } = await supabaseAdmin().rpc("admin_push_campaign", { p_id: id, p_window_hours: windowHours });
  if (error) throw new Error(`admin_push_campaign failed: ${error.message}`);
  return (data as CampaignStats | null) ?? null;
}

/** Share as a percent (one decimal under 10%), or "—" when there is nothing to divide by. */
export function pct(part: number, whole: number): string {
  if (!(whole > 0)) return "—";
  const v = (part / whole) * 100;
  return `${v > 0 && v < 10 ? v.toFixed(1) : Math.round(v)}%`;
}

/**
 * Two-proportion z-test on open rates (opens ÷ phones reached), two-sided.
 * Returns how confident we can be that the leader really is better, and
 * whether there is enough data to say so at all.
 */
export function abVerdict(a: { delivered: number; opened: number }, b: { delivered: number; opened: number }): {
  leader: "A" | "B" | null;
  lift: number | null;
  confidence: number | null;
  enough: boolean;
} {
  const MIN = 30;
  if (a.delivered === 0 || b.delivered === 0) return { leader: null, lift: null, confidence: null, enough: false };
  const pa = a.opened / a.delivered;
  const pb = b.opened / b.delivered;
  const leader = pb > pa ? "B" : pa > pb ? "A" : null;
  const base = leader === "B" ? pa : pb;
  const lift = leader && base > 0 ? (Math.max(pa, pb) - base) / base : null;
  const pool = (a.opened + b.opened) / (a.delivered + b.delivered);
  const se = Math.sqrt(pool * (1 - pool) * (1 / a.delivered + 1 / b.delivered));
  const confidence = se > 0 ? 1 - 2 * (1 - normalCdf(Math.abs(pb - pa) / se)) : null;
  return { leader, lift, confidence, enough: Math.min(a.delivered, b.delivered) >= MIN };
}

function normalCdf(z: number): number {
  // Abramowitz–Stegun 7.1.26 erf approximation; plenty for a dashboard.
  const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return 0.5 * (1 + y);
}

/** "12 min", "3.5 h", "2 days" — how long a tap took. */
export function minutesLabel(m: number | null): string {
  if (m == null) return "—";
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 48 * 60) return `${(m / 60).toFixed(1)} h`;
  return `${Math.round(m / 1440)} days`;
}

/** What an FCM error code means for the admin. */
export const FAILURE_LABEL: Record<string, string> = {
  "messaging/registration-token-not-registered": "App uninstalled or data cleared (device removed)",
  "messaging/invalid-registration-token": "Invalid device token (device removed)",
  "messaging/invalid-argument": "Message rejected by Google (bad image link or payload)",
  "messaging/message-rate-exceeded": "Too many messages to one device",
  "messaging/device-message-rate-exceeded": "Too many messages to one device",
  "messaging/server-unavailable": "Google temporarily unavailable",
  "messaging/internal-error": "Google internal error",
  "messaging/third-party-auth-error": "Firebase credentials problem",
  "messaging/quota-exceeded": "Firebase sending quota exceeded",
  unknown: "Unknown error"
};

/** Codes that mean the app is gone from that phone: an uninstall estimate. */
export const UNINSTALL_CODES = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

/** Readable names for the machine `type` of each notification. */
export const TYPE_LABEL: Record<string, string> = {
  campaign: "Marketing campaign",
  order_placed: "Order placed",
  order_confirmed: "Order confirmed",
  order_packed: "Order packed",
  order_shipped: "Order shipped",
  order_out_for_delivery: "Out for delivery",
  order_delivered: "Delivered",
  order_cancelled: "Order cancelled",
  order_delivery_failed: "Delivery failed",
  order_rejected: "Order rejected",
  payment_expired: "Payment expired",
  payment_failed: "Payment failed",
  payment_success: "Payment received",
  refund_issued: "Refund issued",
  refund_completed: "Refund completed",
  return_requested: "Return requested",
  return_approved: "Return approved",
  return_received: "Return received",
  return_rejected: "Return rejected",
  wishlist_price_drop: "Wishlist price drop",
  wishlist_back_in_stock: "Wishlist back in stock",
  cart_price_drop: "Cart price drop",
  cart_low_stock: "Cart low stock",
  cart_abandoned: "Abandoned cart",
  review_request: "Review request",
  account_welcome: "Welcome",
  security_new_device: "New device sign-in"
};

export function typeLabel(type: string): string {
  return TYPE_LABEL[type] ?? type.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase());
}

/**
 * What success looks like for each automated type — the "Result" column.
 * Recovery types are judged on orders; review requests on reviews written.
 */
export function typeOutcome(r: PushStats["by_type"][number], rupees: (n: number) => string): string {
  if (r.type === "review_request") return r.reviews == null ? "—" : `${r.reviews} review${r.reviews === 1 ? "" : "s"} written`;
  const orders = r.direct_orders + r.assisted_orders;
  if (orders === 0) return "—";
  const verb = r.type === "cart_abandoned" ? "recovered" : "earned";
  return `${orders} order${orders === 1 ? "" : "s"} · ${rupees(r.net)} ${verb}`;
}

/** CSV cell: quoted when needed, and never starting with a formula character. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
