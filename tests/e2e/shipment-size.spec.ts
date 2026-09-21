import { test, expect } from "@playwright/test";
import { deriveShipmentSize, type ShipmentLine } from "@/lib/shipment-size";

// Pure-logic tests: no browser, no server, no Ekart. They live under
// tests/e2e only because that is the configured testDir.
const item = (over: Partial<ShipmentLine> = {}): ShipmentLine => ({
  name: "Thing",
  qty: 1,
  package_length_cm: 20,
  package_width_cm: 15,
  package_height_cm: 10,
  package_weight_kg: 1,
  ...over
});

test.describe("deriveShipmentSize", () => {
  test("a single unit ships as its own measured box", () => {
    const r = deriveShipmentSize([item()]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.size).toMatchObject({ weight_kg: 1, length_cm: 20, width_cm: 15, height_cm: 10, exact: true });
    expect(r.size.billable_kg).toBe(1); // volumetric 0.6 < actual 1
  });

  test("a bulky item is billed on volumetric weight", () => {
    const r = deriveShipmentSize([item({ package_length_cm: 50, package_width_cm: 40, package_height_cm: 30 })]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.size.billable_kg).toBe(12); // 50*40*30/5000
  });

  test("quantity multiplies weight and the box stops being exact", () => {
    const r = deriveShipmentSize([item({ qty: 3 })]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.size.weight_kg).toBe(3);
    expect(r.size.exact).toBe(false);
  });

  test("a combined box is never smaller than its largest item on any axis", () => {
    const r = deriveShipmentSize([
      item({ name: "Long", package_length_cm: 60, package_width_cm: 5, package_height_cm: 5, package_weight_kg: 0.5 }),
      item({ name: "Small", package_length_cm: 10, package_width_cm: 10, package_height_cm: 10, package_weight_kg: 0.5 })
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Combined volume is only 2500 cm³ (cube root ≈ 13.6) but a 60 cm item needs 60 cm.
    expect(r.size.length_cm).toBe(60);
    expect(r.size.weight_kg).toBe(1);
  });

  test("the estimated box never under-states the real volume", () => {
    const r = deriveShipmentSize([item({ qty: 4 }), item({ qty: 2, package_length_cm: 30 })]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const realVolume = 20 * 15 * 10 * 4 + 30 * 15 * 10 * 2;
    expect(r.size.length_cm * r.size.width_cm * r.size.height_cm).toBeGreaterThanOrEqual(realVolume);
  });

  test("missing package data names the offending lines", () => {
    const r = deriveShipmentSize([item({ name: "Measured" }), item({ name: "Unmeasured", package_weight_kg: null })]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("package_not_stated");
    expect(r.missing).toEqual(["Unmeasured"]);
  });

  test("an empty order yields no quote rather than a zero-sized box", () => {
    expect(deriveShipmentSize([]).ok).toBe(false);
  });
});
