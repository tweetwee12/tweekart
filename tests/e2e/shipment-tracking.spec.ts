import { test, expect } from "@playwright/test";
import { isBackWithSeller, statusLabel, statusTone, toTrackEvent, trackingEffect, trackingUrl } from "@/lib/shipment-tracking";

// Pure-logic tests: no browser, no server, no Ekart. Statuses are Ekart's own
// words (swift_status in docs/ekart/openapi.yaml).

test.describe("trackingEffect (Ekart statuses)", () => {
  test("statuses where the courier has the parcel mean shipped", () => {
    for (const s of ["Picked Up", "In Transit", "Out for Delivery", "Undelivered", "Shipment Delayed"]) {
      expect(trackingEffect(s), s).toBe("shipped");
    }
  });

  test("only a real delivery means delivered", () => {
    expect(trackingEffect("Delivered")).toBe("delivered");
    expect(trackingEffect("Undelivered")).toBe("shipped");
    expect(trackingEffect("RTO Delivered")).toBe("returning");
  });

  test("returns are never read as shipments or deliveries", () => {
    for (const s of ["RTO Requested", "Seller RTO Requested", "RTO In Transit", "RTO Out for Delivery", "RTO Failed", "RTO Shipment Delayed"]) {
      expect(trackingEffect(s), s).toBe("returning");
    }
  });

  test("only 'RTO Delivered' means the parcel is back with the seller", () => {
    expect(isBackWithSeller("RTO Delivered")).toBe(true);
    expect(isBackWithSeller("RTO_DELIVERED")).toBe(true);
    for (const s of ["RTO Requested", "Seller RTO Requested", "RTO In Transit", "RTO Out for Delivery", "RTO Failed", "RTO Delivery Failed", "Delivered", "", null]) {
      expect(isBackWithSeller(s), String(s)).toBe(false);
    }
  });

  test("every cancellation is recognised", () => {
    for (const s of ["Cancelled", "Seller Cancelled", "Pickup Cancelled"]) {
      expect(trackingEffect(s), s).toBe("cancelled");
    }
  });

  test("statuses before pickup, and exceptions, move nothing", () => {
    for (const s of ["Order Placed", "Pickup Scheduled", "Pickup Pending", "Out for Pickup", "Not Picked", "Lost", "Damaged", "Not Serviceable", "", null]) {
      expect(trackingEffect(s), String(s)).toBeNull();
    }
  });

  test("tracking links go to Ekart's public tracking page", () => {
    expect(trackingUrl("500999A3408005")).toBe("https://app.elite.ekartlogistics.in/track/500999A3408005");
    expect(trackingUrl("a b/c")).toBe("https://app.elite.ekartlogistics.in/track/a%20b%2Fc");
  });
});

test.describe("tracking history (Ekart updates)", () => {
  test("a webhook push becomes one timeline event", () => {
    // The track_updated body from Ekart's spec.
    const push = {
      ctime: 1657523187604,
      status: "Delivered",
      location: "",
      desc: "Delivered Successfully",
      attempts: "0",
      wbn: "318019134877",
      id: "501346BN6838925",
      edd: 1657523187609
    };
    expect(toTrackEvent(push)).toEqual({ status: "Delivered", desc: "Delivered Successfully", location: null, ctime: 1657523187604 });
  });

  test("an update without a status or a time is dropped, not stored half-empty", () => {
    expect(toTrackEvent({ status: "In Transit" })).toBeNull();
    expect(toTrackEvent({ ctime: 1657523187604 })).toBeNull();
    expect(toTrackEvent({ status: "  ", ctime: 1657523187604 })).toBeNull();
    expect(toTrackEvent(null)).toBeNull();
  });

  test("statuses read as sentences whatever case Ekart sends", () => {
    expect(statusLabel("Out for Delivery")).toBe("Out for delivery");
    expect(statusLabel("OUT_FOR_DELIVERY")).toBe("Out for delivery");
    expect(statusLabel("RTO In Transit")).toBe("RTO in transit");
  });

  test("a delivery reads as good news, a return or loss as bad", () => {
    expect(statusTone("Delivered")).toBe("good");
    expect(statusTone("In Transit")).toBe("neutral");
    expect(statusTone("Pickup booked")).toBe("neutral");
    for (const s of ["RTO Delivered", "Lost", "Damaged", "Undelivered", "Cancelled"]) expect(statusTone(s), s).toBe("bad");
  });
});
