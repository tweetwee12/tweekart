import { test, expect } from "@playwright/test";
import { buildJourney, promisedDeliveryAt, type JourneyInput } from "@/lib/order-journey";

// Pure: the four-step road map on the order page (website and app).

const base: JourneyInput = {
  status: "confirmed",
  placedAt: "2026-09-29T05:00:00.000Z",
  deliveredAt: null,
  etd: null,
  promisedAt: "2026-10-05T05:00:00.000Z",
  events: []
};
const ev = (status: string, at: string) => ({ status, label: status, at, source: "ekart" as const });

test("unpaid orders have no journey", () => {
  expect(buildJourney({ ...base, status: "pending_payment" })).toBeNull();
});

test("a confirmed parcel: ordered, shipping soon, promised date on the last two steps", () => {
  const j = buildJourney(base)!;
  expect(j.headline).toBe("Confirmed");
  expect(j.note).toBe("Shipping soon");
  expect(j.current).toBe(0);
  expect(j.expected_at).toBe(base.promisedAt);
  expect(j.steps.map(s => s.done)).toEqual([true, false, false, false]);
  expect(j.steps[2].at).toBe(base.promisedAt);
  expect(j.steps[3].at).toBe(base.promisedAt);
});

test("Ekart's date replaces the promised one, and scans date each step", () => {
  const j = buildJourney({
    ...base,
    status: "shipped",
    etd: "2026-10-03T12:00:00.000Z",
    events: [ev("Out for Delivery", "2026-10-03T04:00:00.000Z"), ev("In Transit", "2026-10-01T09:00:00.000Z"), ev("Picked Up", "2026-09-30T09:00:00.000Z")]
  })!;
  expect(j.headline).toBe("Out for delivery");
  expect(j.current).toBe(2);
  expect(j.steps[1].at).toBe("2026-09-30T09:00:00.000Z");
  expect(j.steps[2].at).toBe("2026-10-03T04:00:00.000Z");
  expect(j.steps[3]).toMatchObject({ done: false, at: "2026-10-03T12:00:00.000Z" });
});

test("delivered: every step done, no bubble, delivered date", () => {
  const j = buildJourney({ ...base, status: "delivered", deliveredAt: "2026-10-03T10:00:00.000Z" })!;
  expect(j.state).toBe("delivered");
  expect(j.note).toBeNull();
  expect(j.current).toBe(3);
  expect(j.steps[3].at).toBe("2026-10-03T10:00:00.000Z");
});

test("an RTO scan is not out for delivery", () => {
  const j = buildJourney({ ...base, status: "shipped", events: [ev("RTO Out for Delivery", "2026-10-03T04:00:00.000Z")] })!;
  expect(j.steps[2].done).toBe(false);
});

test("cancelled parcels show no dates ahead", () => {
  const j = buildJourney({ ...base, status: "cancelled" })!;
  expect(j.state).toBe("cancelled");
  expect(j.steps.slice(1).every(s => !s.done && s.at === null)).toBe(true);
});

test("promised date = transit days + one dispatch day", () => {
  expect(promisedDeliveryAt(3, new Date("2026-09-29T05:00:00.000Z"))).toBe("2026-10-03T05:00:00.000Z");
  expect(promisedDeliveryAt(null)).toBeNull();
});
