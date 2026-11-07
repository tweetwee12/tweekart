import { test, expect } from "@playwright/test";
import {
  allocateAmount,
  buildEkartShipment,
  buildPickupAddress,
  channelOrderId,
  PICKUP_NAME_MAX,
  splitOrderMoney,
  type PickupSource,
  type ShipmentSource
} from "@/lib/shipment-booking";

// Pure-logic tests: no browser, no server, no Ekart. They live under
// tests/e2e only because that is the configured testDir.

test.describe("allocateAmount", () => {
  test("parts always add back up to the amount", () => {
    for (const [amount, weights] of [
      [49, [1, 1, 1]],
      [100, [333, 333, 334]],
      [7, [5, 3, 2]],
      [1, [10, 10]]
    ] as Array<[number, number[]]>) {
      const parts = allocateAmount(amount, weights);
      expect(parts.reduce((s, p) => s + p, 0)).toBe(amount);
      expect(parts.every(p => Number.isInteger(p) && p >= 0)).toBe(true);
    }
  });

  test("splits in proportion, rounding toward the largest remainder", () => {
    expect(allocateAmount(49, [1000, 500])).toEqual([33, 16]); // 32.67 / 16.33
    expect(allocateAmount(10, [1, 1, 1])).toEqual([4, 3, 3]); // tie goes to the earlier part
  });

  test("zero weights split evenly instead of losing the amount", () => {
    expect(allocateAmount(49, [0, 0])).toEqual([25, 24]);
  });

  test("no parts, nothing to split", () => {
    expect(allocateAmount(49, [])).toEqual([]);
  });
});

test.describe("splitOrderMoney", () => {
  test("a single seller's box carries the whole order", () => {
    const [only] = splitOrderMoney(100, [{ items_total: 899, delivery_fee: 83 }]);
    expect(only).toEqual({ items_total: 899, delivery_fee: 83, discount: 100, collectable: 882 });
  });

  test("a multi-seller order's boxes collect exactly the order total", () => {
    const discount = 101;
    const parcels = [
      { items_total: 1200, delivery_fee: 83 },
      { items_total: 650, delivery_fee: 0 }, // a seller-paid parcel
      { items_total: 150, delivery_fee: 49 } // a flat-rate parcel
    ];
    const split = splitOrderMoney(discount, parcels);
    const subtotal = parcels.reduce((s, p) => s + p.items_total, 0);
    const fees = parcels.reduce((s, p) => s + p.delivery_fee, 0);
    expect(split.reduce((s, c) => s + c.collectable, 0)).toBe(subtotal - discount + fees);
    expect(split.reduce((s, c) => s + c.discount, 0)).toBe(101);
    // Each parcel keeps its own delivery charge; the discount follows item value.
    expect(split.map(c => c.delivery_fee)).toEqual([83, 0, 49]);
    expect(split[0].discount).toBeGreaterThan(split[1].discount);
  });
});

test.describe("channelOrderId", () => {
  test("first booking is order-seller; rebookings get a suffix", () => {
    expect(channelOrderId("TK-2074-9851", "TK103", 1)).toBe("TK-2074-9851-TK103");
    expect(channelOrderId("TK-2074-9851", "TK103", 2)).toBe("TK-2074-9851-TK103-2");
  });
});

test.describe("buildPickupAddress (Ekart)", () => {
  const src = (over: Partial<PickupSource> = {}): PickupSource => ({
    seller_id: "8f14e45f-ceea-467a-9b36-6a5b6b1c0a11",
    seller_code: "TK042",
    business_name: "Ananya Textiles",
    line1: "12 Station Road, Ward 4",
    city: "Barasat",
    state: "West Bengal",
    pincode: "743201",
    phone: "+91 98300 12345",
    ...over
  });

  test("builds Ekart's address body with numeric phone and pincode", () => {
    const r = buildPickupAddress(src(), 1_758_000_000_000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.address).toMatchObject({
      phone: 9830012345,
      address_line1: "12 Station Road, Ward 4",
      pincode: 743201,
      city: "Barasat",
      state: "West Bengal",
      country: "India"
    });
    expect(r.address.alias.startsWith("Ananya-Textiles-TK042-")).toBe(true);
    expect(r.address.alias.length).toBeLessThanOrEqual(PICKUP_NAME_MAX);
  });

  test("a long business name is shortened, never the code or the time", () => {
    const r = buildPickupAddress(src({ business_name: "Sri Lakshmi Venkateswara Handloom & Silk Emporium" }), 1_758_000_000_000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.address.alias.length).toBeLessThanOrEqual(PICKUP_NAME_MAX);
    expect(r.address.alias).toMatch(/^Sri-Lakshmi-[A-Za-z0-9-]*[A-Za-z0-9]-TK042-[a-z0-9]+$/);
    expect(r.address.alias.endsWith(`-TK042-${(1_758_000_000_000).toString(36)}`)).toBe(true);
  });

  test("a different registration time gives a different alias", () => {
    const a = buildPickupAddress(src(), 1_758_000_000_000);
    const b = buildPickupAddress(src(), 1_758_000_060_000);
    expect(a.ok && b.ok && a.address.alias !== b.address.alias).toBe(true);
  });

  test("a bare short address line gets the business name and city", () => {
    const r = buildPickupAddress(src({ line1: "Shop 4" }), 0);
    expect(r.ok && r.address.address_line1).toBe("Ananya Textiles, Shop 4, Barasat");
  });

  test("names every field that stops a registration", () => {
    const r = buildPickupAddress(src({ pincode: "012345", phone: "12345", city: " " }), 0);
    expect(r).toEqual({ ok: false, missing: ["city", "pincode", "phone"] });
  });

  test("an English courier name is used over a business name in another script", () => {
    const r = buildPickupAddress(src({ business_name: "কারুকার্য", courier_name: "Karukarjo" }), 1_758_000_000_000);
    expect(r.ok && r.address.alias.startsWith("Karukarjo-TK042-")).toBe(true);
    const bare = buildPickupAddress(src({ business_name: "কারুকার্য" }), 1_758_000_000_000);
    expect(bare.ok && bare.address.alias.startsWith("TK042-")).toBe(true);
  });

  test("falls back to the seller id when there is no seller code", () => {
    const r = buildPickupAddress(src({ seller_code: null }), 0);
    expect(r.ok && r.address.alias.startsWith("Ananya-Textiles-8f14e45f-")).toBe(true);
  });
});

test.describe("buildEkartShipment", () => {
  const src = (over: Partial<ShipmentSource> = {}): ShipmentSource => ({
    orderNumber: "TK-2074-9851-TK042",
    placedAt: "2026-09-18T20:30:00.000Z", // 2026-09-19 02:00 IST
    paymentMode: "COD",
    money: { items_total: 1180, discount: 0, delivery_fee: 70, collectable: 1250 },
    seller: { name: "Ananya Textiles", gstin: "19ABCDE1234F1Z5", address: "12 Station Road, Barasat", state: "West Bengal", alias: "TK042-abc" },
    buyer: {
      name: "Riya Sen",
      phone: "9830012345",
      alternate_phone: "7479050172",
      line1: "4 Lake Road",
      line2: "Flat 2B",
      city: "Kolkata",
      state: "West Bengal",
      pincode: "700029"
    },
    items: [
      { name: "Cotton kurti", qty: 2, hsn: "6204", category: "Women's clothing" },
      { name: "Dupatta", qty: 1, hsn: null, category: null }
    ],
    size: { weight_kg: 0.75, length_cm: 30.2, width_cm: 25, height_cm: 5 },
    ...over
  });

  test("the alternate phone is its own number, never the delivery phone again", () => {
    const s = buildEkartShipment(src());
    expect(s.consignee_alternate_phone).toBe("7479050172");
    expect(String(s.drop_location.phone)).toBe("9830012345");
    expect(s.consignee_alternate_phone).not.toBe(String(s.drop_location.phone));
  });

  test("COD collects the whole parcel, goods plus delivery", () => {
    const s = buildEkartShipment(src());
    expect(s.payment_mode).toBe("COD");
    expect(s.cod_amount).toBe(1250);
    expect(s.total_amount).toBe(1250);
    expect(s.taxable_amount + s.tax_value).toBeCloseTo(s.total_amount, 2);
  });

  test("GST is extracted from GST-inclusive goods and split CGST/SGST within a state", () => {
    const s = buildEkartShipment(src());
    expect(s.tax_value).toBe(180); // 1180 * 18/118
    expect(s.seller_gst_amount).toBe(90);
    expect(s.consignee_gst_amount).toBe(90);
    expect(s.integrated_gst_amount).toBe(0);
  });

  test("the parcel's own per-line GST is what Ekart gets, when known (migration 103)", () => {
    // 1180 of 5% clothing: 1180 × 5/105 = 56.19.
    const base = src();
    const s = buildEkartShipment(src({ money: { ...base.money, goods_tax: 56.19 } }));
    expect(s.tax_value).toBe(56.19);
    expect(s.taxable_amount + s.tax_value).toBeCloseTo(s.total_amount, 2);
  });

  test("across states the whole tax is IGST", () => {
    const s = buildEkartShipment(src({ buyer: { ...src().buyer, state: "Odisha" } }));
    expect(s.integrated_gst_amount).toBe(180);
    expect(s.seller_gst_amount + s.consignee_gst_amount).toBe(0);
  });

  test("prepaid collects nothing", () => {
    expect(buildEkartShipment(src({ paymentMode: "Prepaid" })).cod_amount).toBe(0);
  });

  test("grams and whole centimetres, rounded up", () => {
    const s = buildEkartShipment(src());
    expect([s.weight, s.length, s.width, s.height]).toEqual([750, 31, 25, 5]);
  });

  test("pickup and return by registered alias; drop address in full", () => {
    const s = buildEkartShipment(src());
    expect(s.pickup_location).toEqual({ name: "TK042-abc" });
    expect(s.return_location).toEqual({ name: "TK042-abc" });
    expect(s.drop_location).toMatchObject({ address: "4 Lake Road, Flat 2B", phone: 9830012345, pin: 700029, country: "India" });
  });

  test("the seller's own invoice number and date go to Ekart, when the parcel has one (migration 106)", () => {
    const s = buildEkartShipment(src({ invoice: { number: "TK042/2627/7", date: "2026-11-06" } }));
    expect(s.invoice_number).toBe("TK042/2627/7");
    expect(s.invoice_date).toBe("2026-11-06");
    expect(s.order_number).toBe("TK-2074-9851-TK042");
  });

  test("an e-way bill number goes as ewbn; none, no field", () => {
    expect(buildEkartShipment(src({ ewbn: "412345678901" }))).toMatchObject({ ewbn: "412345678901" });
    expect("ewbn" in buildEkartShipment(src())).toBe(false);
  });

  test("same state is decided by state code, so spelling does not split the tax wrongly", () => {
    // GSTIN 19 = West Bengal; the buyer's state as real orders spelt it.
    const s = buildEkartShipment(src({ buyer: { ...src().buyer, state: "WESTBENGAL" } }));
    expect(s.integrated_gst_amount).toBe(0);
    expect(s.seller_gst_amount).toBe(90);
  });

  test("an unregistered seller is URP; invoice date is the IST day", () => {
    const s = buildEkartShipment(src({ seller: { ...src().seller, gstin: null } }));
    expect(s.seller_gst_tin).toBe("URP");
    expect(s.invoice_date).toBe("2026-09-19");
    expect(s.quantity).toBe(3);
    expect(s.products_desc).toBe("Cotton kurti x2, Dupatta");
    expect(s.category_of_goods).toBe("Women's clothing");
    expect(s.hsn_code).toBe("6204");
  });
});
