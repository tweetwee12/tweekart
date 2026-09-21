import { expect, test, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { TEST_USERS } from "./helpers/auth";

/**
 * The database refuses everyone but the server (migration 066).
 *
 * These go straight to Supabase's public REST API with the public anon key —
 * exactly what anyone can do from a browser console, bypassing the app and all
 * of its guards. Nothing here writes: reads are count-only HEADs, the update
 * matches no row, and the RPCs are called with ids that do not exist. So the
 * spec is safe to run against the live project even if a grant has regressed.
 */

function env(): { url: string; anon: string } {
  const fromFile = Object.fromEntries(
    readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .filter(l => /^[A-Z0-9_]+=/.test(l))
      .map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")])
  );
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? fromFile.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? fromFile.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY not set");
  return { url, anon };
}

const ZERO = "00000000-0000-4000-8000-000000000000";
const DENIED = [401, 403];

// Everything but the storefront catalogue.
const PRIVATE_TABLES = [
  "sellers",
  "seller_applications",
  "seller_profile_change_requests",
  "user_profiles",
  "orders",
  "order_items",
  "order_shipments",
  "addresses",
  "carts",
  "cart_items",
  "wishlist_items",
  "payouts",
  "bank_accounts",
  "agents",
  "agent_ledger",
  "agent_withdrawals",
  "b2b_orders",
  "b2b_payment_receipts",
  "coupons",
  "coupon_redemptions",
  "returns",
  "reviews",
  "audit_logs",
  "analytics_events",
  "verified_phones",
  "product_variants",
  "stock_ledger"
];

function headers(token: string, anon: string) {
  return { apikey: anon, Authorization: `Bearer ${token}` };
}

async function countStatus(request: APIRequestContext, table: string, token: string) {
  const { url, anon } = env();
  const res = await request.head(`${url}/rest/v1/${table}?select=*&limit=0`, {
    headers: { ...headers(token, anon), Prefer: "count=exact" }
  });
  return res.status();
}

test.describe("database lockdown — anonymous key", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("private tables are refused", async ({ request }) => {
    const { anon } = env();
    const open: string[] = [];
    for (const t of PRIVATE_TABLES) {
      if (!DENIED.includes(await countStatus(request, t, anon))) open.push(t);
    }
    expect(open, "tables the anon key can still read").toEqual([]);
  });

  test("the storefront catalogue is readable, live rows only", async ({ request }) => {
    const { url, anon } = env();
    for (const path of ["products?select=slug&limit=1", "brands?select=slug&limit=1", "categories?select=slug&limit=1", "cms_sections?select=id&limit=1"]) {
      const res = await request.get(`${url}/rest/v1/${path}`, { headers: headers(anon, anon) });
      expect(res.status(), path).toBe(200);
    }
    const hidden = await request.get(`${url}/rest/v1/products?select=id&visible=eq.false&limit=5`, {
      headers: headers(anon, anon)
    });
    expect(await hidden.json()).toEqual([]);
  });

  test("the platform's commission rates are not readable", async ({ request }) => {
    const { url, anon } = env();
    const res = await request.get(`${url}/rest/v1/categories?select=commission_pct&limit=1`, {
      headers: headers(anon, anon)
    });
    expect(DENIED).toContain(res.status());
  });

  test("the catalogue cannot be written", async ({ request }) => {
    const { url, anon } = env();
    const res = await request.patch(`${url}/rest/v1/products?id=eq.${ZERO}`, {
      headers: { ...headers(anon, anon), "Content-Type": "application/json" },
      data: { price: 1 }
    });
    expect(DENIED).toContain(res.status());
  });

  test("order and payment functions cannot be called", async ({ request }) => {
    const { url, anon } = env();
    for (const [fn, args] of [
      ["mark_order_paid", { p_order_id: ZERO, p_razorpay_payment_id: "x", p_razorpay_order_id: "x" }],
      ["mark_cod_placed", { p_order_id: ZERO, p_user_id: ZERO }],
      ["cancel_pending_order", { p_order_id: ZERO, p_user_id: ZERO }],
      ["credit_agent_referral_pending", { p_b2b_order_id: ZERO }]
    ] as const) {
      const res = await request.post(`${url}/rest/v1/rpc/${fn}`, {
        headers: { ...headers(anon, anon), "Content-Type": "application/json" },
        data: args
      });
      expect(DENIED, fn).toContain(res.status());
    }
  });
});

test.describe("database lockdown — signed-in user", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  async function customerToken(request: APIRequestContext): Promise<string> {
    const { url, anon } = env();
    const res = await request.post(`${url}/auth/v1/token?grant_type=password`, {
      headers: { apikey: anon, "Content-Type": "application/json" },
      data: TEST_USERS.customer
    });
    expect(res.ok(), "test customer sign-in").toBe(true);
    return (await res.json()).access_token as string;
  }

  test("a signed-in customer cannot read private tables", async ({ request }) => {
    const token = await customerToken(request);
    const open: string[] = [];
    for (const t of ["user_profiles", "orders", "addresses", "sellers", "order_shipments"]) {
      if (!DENIED.includes(await countStatus(request, t, token))) open.push(t);
    }
    expect(open, "tables a signed-in user can still read").toEqual([]);
  });

  test("a signed-in customer cannot make themselves admin", async ({ request }) => {
    const token = await customerToken(request);
    const { url, anon } = env();
    // Matches no row even if the grant ever came back: nothing can change.
    const res = await request.patch(`${url}/rest/v1/user_profiles?user_id=eq.${ZERO}`, {
      headers: { ...headers(token, anon), "Content-Type": "application/json" },
      data: { role: "admin" }
    });
    expect(DENIED).toContain(res.status());
  });
});
