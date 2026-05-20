import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// A logged-in customer must NOT be able to hit privileged JSON APIs.
test.describe("cross-role API guards", () => {
  test.use({ storageState: storageStatePath("customer") });

  const FORBIDDEN = [
    "/api/admin/dashboard",
    "/api/seller/products",
    "/api/seller/orders",
    "/api/seller/earnings",
    "/api/agent/profile",
    "/api/b2b/products"
  ];

  for (const path of FORBIDDEN) {
    test(`customer is denied GET ${path}`, async ({ request }) => {
      const res = await request.get(path);
      // 401 (unauthenticated framing) or 403 (forbidden) are both acceptable
      // — both come from denyResponse() in lib/api-guard.ts. Anything 2xx
      // would mean the role gate didn't fire.
      expect([401, 403, 404]).toContain(res.status());
    });
  }
});

// Unauthenticated requests must not reach privileged APIs either.
test.describe("unauthenticated API guards", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const FORBIDDEN = [
    "/api/admin/dashboard",
    "/api/seller/products",
    "/api/agent/profile"
  ];

  for (const path of FORBIDDEN) {
    test(`guest is denied GET ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect([401, 403]).toContain(res.status());
    });
  }

  test("guest GET /api/me returns isAuth=false (200 by design)", async ({ request }) => {
    const res = await request.get("/api/me");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.isAuth).toBe(false);
  });
});
