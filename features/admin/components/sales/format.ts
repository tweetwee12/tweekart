// Formatting for Admin → Sales. Client-safe.
//
// Money keeps its paise only when it has any: commission and seller earnings
// are computed to the paisa (083), merchandise values are whole rupees, and
// "₹1,299.00" next to "₹1,299" reads as two different kinds of number.

export function money(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  const sign = v < 0 ? "−" : "";
  const abs = Math.abs(Math.round(v * 100) / 100);
  const whole = Number.isInteger(abs);
  return `${sign}₹${abs.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** ₹1.2L / ₹3.4Cr / ₹12.5K — chart axes only, never a figure someone reconciles. */
export function compactMoney(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return `${s}₹${Math.round(a)}`;
}

export function count(n: number | null | undefined): string {
  return Number(n ?? 0).toLocaleString("en-IN");
}

/** Whole-percent change, or null when there was nothing before (DeltaChip shows "New"). */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const DAY_TIME = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function fmtDate(iso: string | null | undefined): string {
  return iso ? DAY.format(new Date(iso)) : "—";
}

export function fmtDateTime(iso: string | null | undefined): string {
  return iso ? DAY_TIME.format(new Date(iso)) : "—";
}

/** A calendar date (YYYY-MM-DD) as "2 Oct 2026" — no timezone shift. */
export function fmtDay(date: string): string {
  return DAY.format(new Date(`${date}T12:00:00+05:30`));
}

export function bucketLabel(bucket: string, grain: "day" | "week" | "month"): string {
  const d = new Date(`${bucket}T12:00:00+05:30`);
  if (grain === "month") return d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
