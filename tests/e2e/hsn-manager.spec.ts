// The HSN master, its keyword search, and the admin HSN manager (migration 076).
import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.describe("HSN search API", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("finds codes by the words a seller would type, not just by code", async ({ request }) => {
    // The official description for a saree is "SAREES" / "SAREE" — this works
    // from the master. The point of the test is that a WORD query returns
    // codes at all: the old field could only confirm an exact code.
    const saree = await request.get("/api/hsn/search?q=saree&limit=5");
    expect(saree.ok()).toBeTruthy();
    const sareeBody = await saree.json();
    expect(sareeBody.ok).toBe(true);
    expect(sareeBody.items.length).toBeGreaterThan(0);
    expect(sareeBody.items.every((r: { description: string }) => /sare/i.test(r.description))).toBe(true);

    // Digits are a prefix search, shortest (most general) code first, so a
    // seller typing 8471 sees the heading before its ninety children.
    const digits = await request.get("/api/hsn/search?q=8471&limit=5");
    const digitsBody = await digits.json();
    expect(digitsBody.items[0].code).toBe("8471");
    expect(digitsBody.items.every((r: { code: string }) => r.code.startsWith("8471"))).toBe(true);

    // A one-character query is not a search.
    const tooShort = await request.get("/api/hsn/search?q=s");
    expect((await tooShort.json()).items).toEqual([]);
  });

  test("lookup resolves a real code from the master, and flags one that isn't", async ({ request }) => {
    const real = await request.get("/api/hsn/lookup?code=8471");
    const realBody = await real.json();
    expect(realBody.ok).toBe(true);
    expect(realBody.source).toBe("master");
    expect(realBody.description).toMatch(/data processing/i);

    // 00000000 is in the catalogue but is not an HSN code. It must not resolve.
    const fake = await request.get("/api/hsn/lookup?code=00000000");
    const fakeBody = await fake.json();
    expect(fakeBody.ok).toBe(false);
  });

  test("the master is not readable anonymously", async ({ browser }) => {
    const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const res = await anon.request.get("/api/hsn/search?q=saree");
    expect(res.status()).toBe(401);
    await anon.close();
  });
});

test.describe("HSN manager", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("lists the codes in use and can set then clear a rate", async ({ page, request }) => {
    await page.goto("/admin/hsn");
    await expect(page.getByRole("heading", { name: "HSN manager" })).toBeVisible({ timeout: 60_000 });
    // Default tab is the codes the catalogue actually uses.
    await expect(page.getByRole("button", { name: /^In use \(\d+\)$/ })).toBeVisible();

    // 9985 is a SAC heading no listing uses — safe to write to and clear.
    const CODE = "9985";
    const set = await request.put("/api/admin/hsn", {
      data: { code: CODE, gst_rate_pct: 18, rate_note: "e2e probe" }
    });
    expect(set.status()).toBe(200);
    expect((await set.json()).ok).toBe(true);

    const after = await request.get(`/api/admin/hsn?q=${CODE}&kind=sac&limit=5`);
    const row = (await after.json()).items.find((r: { code: string }) => r.code === CODE);
    expect(row.gst_rate_pct).toBe(18);
    expect(row.rate_source).toBe("code");

    // null clears it; 0 must stay a usable rate, so the two cannot be conflated.
    const cleared = await request.put("/api/admin/hsn", {
      data: { code: CODE, gst_rate_pct: null, rate_note: null }
    });
    expect(cleared.status()).toBe(200);
    const back = await request.get(`/api/admin/hsn?q=${CODE}&kind=sac&limit=5`);
    const rowBack = (await back.json()).items.find((r: { code: string }) => r.code === CODE);
    expect(rowBack.gst_rate_pct).toBeNull();
  });

  test("refuses a rate outside 0–100 and a code not in the master", async ({ request }) => {
    const tooHigh = await request.put("/api/admin/hsn", { data: { code: "9985", gst_rate_pct: 150 } });
    expect(tooHigh.status()).toBe(400);

    const notReal = await request.put("/api/admin/hsn", { data: { code: "00000000", gst_rate_pct: 18 } });
    expect(notReal.status()).toBe(400);
    expect((await notReal.json()).reason).toMatch(/not in the HSN master/i);
  });

  test("the invalid-code fixer lists affected listings and refuses a fake code", async ({ request }) => {
    const res = await request.get("/api/admin/hsn/listing");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.items)).toBe(true);

    for (const it of body.items) {
      // Only the mechanical fix is ever prefilled: the typed code shortened
      // until it is real. A category hint must never arrive as a suggestion.
      if (it.suggestion_kind === "ancestor") {
        expect(it.bad_code.startsWith(it.suggestion)).toBe(true);
        // 6+ digits: a real subheading the seller mistyped the tail of, not a
        // 4-digit heading that merely shares leading digits.
        expect(it.suggestion.length).toBeGreaterThanOrEqual(6);
      } else {
        expect(it.suggestion).toBeNull();
      }
    }

    // A fix must be refused unless the replacement is a real code — the whole
    // point is that free-typed numbers stop getting in.
    if (body.items.length > 0) {
      const target = body.items[0];
      const bad = await request.put("/api/admin/hsn/listing", {
        data: { product_id: target.product_id, hsn_code: "99999999" }
      });
      expect(bad.status()).toBe(400);
      expect((await bad.json()).reason).toMatch(/not in the HSN master/i);

      // And the listing is untouched.
      const again = await request.get("/api/admin/hsn/listing");
      const still = (await again.json()).items.find(
        (i: { product_id: string }) => i.product_id === target.product_id
      );
      expect(still?.bad_code).toBe(target.bad_code);
    }
  });

  test("a non-admin cannot read or write the manager", async ({ browser }) => {
    const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    expect((await anon.request.get("/api/admin/hsn?q=8471")).status()).toBe(403);
    expect((await anon.request.put("/api/admin/hsn", { data: { code: "9985", gst_rate_pct: 5 } })).status()).toBe(403);
    expect((await anon.request.get("/api/admin/hsn/listing")).status()).toBe(403);
    expect(
      (await anon.request.put("/api/admin/hsn/listing", { data: { product_id: "x", hsn_code: "6109" } })).status()
    ).toBe(403);
    await anon.close();
  });
});
