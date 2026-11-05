import { expect, test } from "@playwright/test";

// Vercel renders pages on a UTC clock. Pin this process to UTC so the
// assertions below fail the way production did, whatever the dev machine's zone.
process.env.TZ = "UTC";

import { courierEtaDate, istDate, istDateTime, paymentSummary } from "../../lib/format";

test.describe("India-time dates on a UTC server", () => {
  test("the clock really is UTC here, so a bare toLocaleString shows the old bug", () => {
    expect(new Date("2026-09-18T23:12:39Z").toLocaleString("en-IN")).toBe("18/9/2026, 11:12:39 pm");
  });

  test("an order placed at 4:42 am IST reads as 19 Sep, not 18 Sep 11:12 pm", () => {
    expect(istDateTime("2026-09-18T23:12:39.00182+00:00")).toBe("19/9/2026, 4:42:39 am");
  });

  test("a 2 am order on 1 Oct is invoiced on 1 Oct, not 30 Sep (the GST month)", () => {
    expect(istDate("2026-09-30T20:30:00Z")).toBe(new Date(Date.UTC(2026, 9, 1)).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }));
  });

  test("short day-month form", () => {
    expect(istDate("2026-10-04T20:00:00Z", { day: "numeric", month: "short" })).toBe(
      new Date(Date.UTC(2026, 9, 5)).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" })
    );
  });
});

test.describe("courierEtaDate", () => {
  const oct = (d: number) => new Date(Date.UTC(2026, 9, d)).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

  test("an absolute ISO time is shown on India's calendar", () => {
    expect(courierEtaDate("2026-10-04T20:00:00.000Z")).toBe(oct(5));
  });

  test("a zone-less courier time is the courier's India time, so late evening stays on its day", () => {
    expect(courierEtaDate("2026-10-04 23:00:00")).toBe(oct(4));
    expect(courierEtaDate("2026-10-04 18:00:00")).toBe(oct(4));
  });

  test("a bare date or a written date keeps its day", () => {
    expect(courierEtaDate("2026-10-04")).toBe(oct(4));
    expect(courierEtaDate("Oct 4, 2026")).toBe(oct(4));
  });

  test("anything unparseable is shown as given", () => {
    expect(courierEtaDate("2-3 days")).toBe("2-3 days");
  });
});

test.describe("paymentSummary", () => {
  test("cash on delivery never reads as an unpaid debt once the order is over", () => {
    expect(paymentSummary("cod", "pending", "cancelled")).toBe("Cash on delivery · nothing charged");
    expect(paymentSummary("cod", "pending", "rejected")).toBe("Cash on delivery · nothing charged");
    expect(paymentSummary("cod", "pending", "delivered")).toBe("Cash on delivery · paid");
    expect(paymentSummary("cod", "paid", "delivered")).toBe("Cash on delivery · paid");
    expect(paymentSummary("cod", "pending", "shipped")).toBe("Cash on delivery · pay when it arrives");
    expect(paymentSummary("cod", "refunded", "delivered")).toBe("Cash on delivery · refunded");
  });

  test("online payments", () => {
    expect(paymentSummary("razorpay", "paid", "placed")).toBe("Paid online");
    expect(paymentSummary("razorpay", "refunded", "cancelled")).toBe("Paid online · refunded");
    expect(paymentSummary("razorpay", "failed", "pending_payment")).toBe("Online payment failed");
    expect(paymentSummary("razorpay", "pending", "cancelled")).toBe("Online · nothing charged");
    expect(paymentSummary("razorpay", "pending", "pending_payment")).toBe("Online · awaiting payment");
  });
});
