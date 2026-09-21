import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

/**
 * Guards and input checks on the courier-booking and pickup APIs.
 *
 * Every request here is refused before anything is written or any Ekart
 * call is made: wrong role, bad input, or an order id that does not exist. A
 * real booking would create a real Ekart shipment, so none is attempted.
 */

const NO_SUCH_ORDER = "00000000-0000-4000-8000-000000000000";
const NO_SUCH_SELLER = "00000000-0000-4000-8000-000000000001";

test.describe("booking API — role guards", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("a customer cannot book or cancel a courier", async ({ request }) => {
    expect((await request.post(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`)).status()).toBe(403);
    expect((await request.delete(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`)).status()).toBe(403);
  });

  test("a customer cannot edit a seller's pickup address", async ({ request }) => {
    const res = await request.patch(`/api/admin/sellers/${NO_SUCH_SELLER}/pickup`, {
      data: { line1: "12 Station Road", city: "Barasat", state: "West Bengal", pincode: "743201" }
    });
    expect(res.status()).toBe(403);
  });
});

test.describe("booking API — guest", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a guest cannot book a courier", async ({ request }) => {
    expect((await request.post(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`)).status()).toBe(403);
  });
});

test.describe("booking API — seller", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("booking an order that is not the seller's books nothing", async ({ request }) => {
    const res = await request.post(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`);
    // 503 where Ekart is not connected (checked first), 404 where it is.
    expect([404, 503]).toContain(res.status());
    expect(await res.json()).toMatchObject({ ok: false });
  });

  test("a seller cannot move a parcel on an order that is not theirs", async ({ request }) => {
    const res = await request.post(`/api/seller/orders/${NO_SUCH_ORDER}/fulfill`, { data: { next: "confirmed" } });
    expect(res.status()).toBe(409);
    expect((await res.json()).ok).toBe(false);
  });

  test("cancelling with no booking says so", async ({ request }) => {
    const res = await request.delete(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`);
    expect(res.status()).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false, reason: "not_found" });
  });
});

test.describe("pickup address API — admin validation", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("rejects a pincode that cannot be a PIN", async ({ request }) => {
    const res = await request.patch(`/api/admin/sellers/${NO_SUCH_SELLER}/pickup`, {
      data: { line1: "12 Station Road", city: "Barasat", state: "West Bengal", pincode: "012345" }
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, reason: "invalid", field: "pincode" });
  });

  test("rejects an Ekart pickup alias longer than 36 characters", async ({ request }) => {
    const res = await request.patch(`/api/admin/sellers/${NO_SUCH_SELLER}/pickup`, {
      data: {
        line1: "12 Station Road",
        city: "Barasat",
        state: "West Bengal",
        pincode: "743201",
        pickup_alias: "x".repeat(37)
      }
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ field: "pickup_alias" });
  });

  test("an unknown seller is a 404, not a silent success", async ({ request }) => {
    const res = await request.patch(`/api/admin/sellers/${NO_SUCH_SELLER}/pickup`, {
      data: { line1: "12 Station Road", city: "Barasat", state: "West Bengal", pincode: "743201" }
    });
    expect(res.status()).toBe(404);
  });
});

test.describe("tracking webhook", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("refuses an Ekart push without the shared key", async ({ request }) => {
    const body = { id: "500999A3408005", status: "Delivered" };
    expect((await request.post("/api/courier/ekart", { data: body })).status()).toBe(401);
    expect((await request.post("/api/courier/ekart?key=not-the-key", { data: body })).status()).toBe(401);
  });

  test("the old Shiprocket webhook is gone", async ({ request }) => {
    expect((await request.post("/api/courier/tracking", { data: {} })).status()).toBe(404);
  });

  test("the tracking sync is not publicly callable", async ({ request }) => {
    expect([401, 500]).toContain((await request.get("/api/cron/sync-tracking")).status());
  });
});

// A live product with a stated package size, sold from pincode 700080.
const RATEABLE_PRODUCT = "14a17d86-6c70-465e-aa4d-682a89610af5";

test.describe("delivery priced at the courier's rate", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("buy-now totals include this parcel's charge to the default address", async ({ request }) => {
    const res = await request.post("/api/checkout/revalidate", {
      data: { buy_now: { product_id: RATEABLE_PRODUCT, qty: 1 }, payment_method: "razorpay" }
    });
    const body = await res.json();
    test.skip(!body.valid, "fixture product is not buyable right now");
    expect(body.delivery_pending).toBe(false);
    expect(body.delivery_parcels).toBe(1);
    // The Ekart rate, or the flat fallback where Ekart is not connected.
    expect(body.totals.delivery_fee).toBeGreaterThan(0);
    expect(body.totals.total).toBe(body.totals.subtotal - body.totals.discount + body.totals.delivery_fee);
  });

  test("cash on delivery never costs less to deliver than prepaid", async ({ request }) => {
    const quote = async (payment_method: string) =>
      (
        await (
          await request.post("/api/checkout/revalidate", {
            data: { buy_now: { product_id: RATEABLE_PRODUCT, qty: 1 }, payment_method }
          })
        ).json()
      ).totals.delivery_fee as number;
    const [prepaid, cod] = [await quote("razorpay"), await quote("cod")];
    expect(cod).toBeGreaterThanOrEqual(prepaid);
  });

  test("the product page's COD extra is the one checkout adds", async ({ request }) => {
    const page = await (await request.get(`/api/serviceability?pincode=743222&slug=cp-plus-wifi-home-camera-u8vs92`)).json();
    test.skip(!page.serviceable || !page.cod_available || page.delivery_fee_cod == null, "COD not priced for the fixture here");
    const quote = async (payment_method: string) =>
      (
        await (
          await request.post("/api/checkout/revalidate", {
            data: { buy_now: { product_id: RATEABLE_PRODUCT, qty: 1 }, payment_method }
          })
        ).json()
      ).totals.delivery_fee as number;
    const [prepaid, cod] = [await quote("razorpay"), await quote("cod")];
    // Checkout prices the customer's own pincode, which may be another zone;
    // Ekart's COD fee depends only on the amount, so the extra must agree
    // (each total is rounded up on its own, hence the rupee of slack).
    expect(Math.abs(cod - prepaid - (page.delivery_fee_cod - page.delivery_fee))).toBeLessThanOrEqual(1);
  });

  test("the cart leaves delivery to checkout", async ({ request }) => {
    const cart = await (await request.get("/api/cart")).json();
    expect(cart.summary.delivery_at_checkout).toBe(true);
    expect(cart.summary.delivery).toBe(0);
  });
});

// A live listing with NO package size (TWEET's USB hub): checkout sells it at
// the flat fee, so the product page must say so rather than "unavailable".
const UNSIZED_SLUG = "frontech-4-port-usb-hub-nc-0033-c7sfpu";
const RATEABLE_SLUG = "cp-plus-wifi-home-camera-u8vs92";

test.describe("product page delivery line", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a listing with no package size is offered at the flat fee, not refused", async ({ request }) => {
    const body = await (await request.get(`/api/serviceability?pincode=743222&slug=${UNSIZED_SLUG}`)).json();
    test.skip(body.reason === "product_not_found", "fixture product is not live right now");
    test.skip(body.reason === "package_not_stated", "Ekart not connected here, so the pincode cannot be checked");
    test.skip(body.fee_basis === "courier", "the fixture listing has since been given a package size");
    expect(body).toMatchObject({ serviceable: true, delivery_fee: 49, fee_basis: "flat" });
    // The flat fee is the same however the buyer pays.
    if (body.cod_available) expect(body.delivery_fee_cod).toBe(49);
    else expect(body.delivery_fee_cod).toBeNull();
  });

  test("a sized listing is priced at the courier's rate and says so", async ({ request }) => {
    const body = await (await request.get(`/api/serviceability?pincode=743222&slug=${RATEABLE_SLUG}`)).json();
    test.skip(body.reason === "product_not_found", "fixture product is not live right now");
    test.skip(body.reason === "not_configured", "Ekart not connected here");
    expect(body.serviceable).toBe(true);
    expect(body.fee_basis).toBe("courier");
    expect(body.delivery_fee).toBeGreaterThan(0);
  });

  test("the page quotes both charges: pay online, and the higher cash-on-delivery one", async ({ request }) => {
    const body = await (await request.get(`/api/serviceability?pincode=743222&slug=${RATEABLE_SLUG}`)).json();
    test.skip(!body.serviceable || !body.cod_available, "COD not offered for the fixture here");
    expect(body.delivery_fee_cod).toBeGreaterThan(body.delivery_fee);
  });
});

test.describe("basket serviceability API", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a malformed pincode is reported as such", async ({ request }) => {
    const res = await request.post("/api/serviceability", {
      data: { pincode: "12345", items: [{ product_id: NO_SUCH_ORDER, qty: 1 }] }
    });
    expect(await res.json()).toMatchObject({ serviceable: false, reason: "invalid_pincode" });
  });

  test("a basket of unknown products is not claimed deliverable", async ({ request }) => {
    const res = await request.post("/api/serviceability", {
      data: { pincode: "743222", items: [{ product_id: NO_SUCH_ORDER, qty: 1 }, { product_id: "not-a-uuid", qty: 2 }] }
    });
    expect(await res.json()).toMatchObject({ serviceable: false, reason: "product_not_found" });
  });
});
