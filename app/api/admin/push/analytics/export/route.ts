import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { csvCell, getPushStats, parseRange, parseWindow, typeLabel } from "@/features/notifications/push-analytics";

// GET /api/admin/push/analytics/export?days=30&window=24
// Push analytics as CSV (opens in Excel): campaigns, then notification types,
// then daily totals. Aggregates only — no customer-level rows leave the DB.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const url = new URL(req.url);
  const days = parseRange(url.searchParams.get("days") ?? undefined);
  const windowHours = parseWindow(url.searchParams.get("window") ?? undefined);
  const s = await getPushStats(days, windowHours);

  const rows: unknown[][] = [
    [`Tweekart push analytics — last ${days} days, ${windowHours}-hour attribution window, exported ${new Date().toISOString()}`],
    [],
    ["CAMPAIGNS"],
    ["Campaign", "Sent at", "Opens page", "Sent", "Reached a phone", "Opened", "Direct orders", "Assisted orders", "Direct revenue (net)", "Total revenue (net)"],
    ...s.campaigns.map(c => [c.title, c.sent_at, c.route, c.sent, c.tracked ? c.delivered : "", c.opened, c.direct_orders, c.assisted_orders, c.direct_net, c.net]),
    [],
    ["NOTIFICATION TYPES"],
    ["Type", "Tab", "Sent", "Reached a phone", "Opened", "Direct orders", "Assisted orders", "Direct revenue (net)", "Total revenue (net)", "Reviews written"],
    ...s.by_type.map(r => [typeLabel(r.type), r.category, r.sent, r.tracked ? r.delivered : "", r.opened, r.direct_orders, r.assisted_orders, r.direct_net, r.net, r.reviews ?? ""]),
    [],
    ["DAILY"],
    ["Day (IST)", "Sent", "Reached a phone", "Opened", "Direct orders", "Direct revenue (net)"],
    ...s.daily.map(d => [d.day, d.sent, d.tracked ? d.delivered : "", d.opened, d.orders, d.revenue ?? 0])
  ];
  const csv = "﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const name = `tweekart-push-analytics-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store"
    }
  });
}
