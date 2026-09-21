import { expect, test } from "@playwright/test";
import { allowAttempt, normalizeOrderNo } from "@/lib/track-order";

// The no-login tracking page (/track-order) and its API. Only misses are
// exercised against the server: a hit needs a real customer's phone number,
// which does not belong in a test file.

test.describe("order number input", () => {
  test("any spelling of the same number is accepted", () => {
    for (const raw of ["TK-5771-9267", "tk-5771-9267", "TK57719267", "57719267", " tk 5771 9267 ", "TK–5771–9267"]) {
      expect(normalizeOrderNo(raw), raw).toBe("TK-5771-9267");
    }
  });

  test("anything that is not an order number is refused", () => {
    for (const raw of ["", "TK-577-9267", "TK-5771-92670", "AB-5771-9267", "hello", null, undefined]) {
      expect(normalizeOrderNo(raw), String(raw)).toBeNull();
    }
  });

  test("attempts are capped per key and window", () => {
    const key = `test-${Math.random()}`;
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(allowAttempt(key, 3, 60_000, t0 + i)).toBe(true);
    expect(allowAttempt(key, 3, 60_000, t0 + 10)).toBe(false);
    // Once the window has passed, attempts are allowed again.
    expect(allowAttempt(key, 3, 60_000, t0 + 61_000)).toBe(true);
  });
});

test.describe("track-order API", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a made-up order is not found, and says nothing more", async ({ request }) => {
    const res = await request.post("/api/track-order", { data: { order_no: "TK-1000-1000", phone: "9876543210" } });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ ok: false, reason: "not_found" });
  });

  test("malformed input is treated the same as a miss", async ({ request }) => {
    for (const data of [{}, { order_no: "hello", phone: "123" }, { order_no: "TK-1000-1000" }]) {
      const res = await request.post("/api/track-order", { data });
      expect(res.status(), JSON.stringify(data)).toBe(404);
    }
  });

  test("the page loads without signing in", async ({ page }) => {
    await page.goto("/track-order?order=TK-1000-1000");
    await expect(page.getByRole("heading", { name: "Track your order" })).toBeVisible();
    await expect(page.getByPlaceholder("TK-1234-5678")).toHaveValue("TK-1000-1000");
  });
});
