// The seller payout bank account: saving one, and — the part that actually
// broke — seeing it again afterwards.
//
// `getSellerAccount()` used to fetch the seller with
// `profile:user_profiles!inner(status)`. There is no declared FK between
// `sellers` and `user_profiles`, so PostgREST answered PGRST200 and the query
// returned no row at all. The error was discarded, so the account page rendered
// empty and the bank card fell back to its "add an account" form — after a
// successful save. Sellers concluded it had not worked and submitted again,
// which is how 149 orphaned `bank_accounts` rows accumulated.
//
// These tests therefore assert the READ, not just the write.
import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("seller") });

test("the account page loads the seller's own details, not an empty shell", async ({ page }) => {
  await page.goto("/seller/account");
  // h1 specifically: the panel top bar carries an "Account" heading too.
  await expect(page.locator("h1", { hasText: "Account" })).toBeVisible({ timeout: 60_000 });

  // The page is driven by getSellerAccount(). If that query returns nothing,
  // every one of these falls back to a placeholder — which is exactly the bug.
  const signIn = page.locator("section", { hasText: "Sign-in and status" }).first();
  await expect(signIn).toBeVisible();
  await expect(signIn.getByText("@", { exact: false }).first()).toBeVisible();
  await expect(signIn.getByText(/^(active|suspended|pending)$/i).first()).toBeVisible();
});

test("a saved bank account is still shown after reloading", async ({ page, request }) => {
  const account = {
    beneficiary_name: "E2E Probe Beneficiary",
    account_number: "123456789012",
    ifsc: "HDFC0001234",
    bank_name: "E2E Probe Bank",
    branch: "Probe Branch"
  };

  const res = await request.post("/api/seller/bank-account", { data: account });
  expect(res.status(), await res.text()).toBe(200);
  expect((await res.json()).ok).toBe(true);

  // The regression: reload and the details must come back. Before the fix this
  // showed the blank "Save bank account" form instead.
  await page.goto("/seller/account");
  const card = page.locator("section", { hasText: "Payout bank account" }).first();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.getByText(account.beneficiary_name)).toBeVisible();
  await expect(card.getByText(account.ifsc)).toBeVisible();
  await expect(card.getByText(account.bank_name, { exact: false })).toBeVisible();
  // Only the last four digits are ever rendered.
  await expect(card.getByText(/•+ 9012/)).toBeVisible();
  await expect(card.getByText(account.account_number)).toHaveCount(0);

  // With an account on file the card starts read-only, behind an Edit button.
  await expect(card.getByRole("button", { name: /^edit$/i })).toBeVisible();
});

test("bad account numbers and IFSC codes are refused", async ({ request }) => {
  const base = {
    beneficiary_name: "E2E Probe Beneficiary",
    account_number: "123456789012",
    ifsc: "HDFC0001234",
    bank_name: "E2E Probe Bank"
  };

  const shortAcct = await request.post("/api/seller/bank-account", { data: { ...base, account_number: "123" } });
  expect(shortAcct.status()).toBe(400);
  expect((await shortAcct.json()).reason).toBe("invalid_account_number");

  const badIfsc = await request.post("/api/seller/bank-account", { data: { ...base, ifsc: "NOPE1234567" } });
  expect(badIfsc.status()).toBe(400);
  expect((await badIfsc.json()).reason).toBe("invalid_ifsc");

  const noName = await request.post("/api/seller/bank-account", { data: { ...base, beneficiary_name: "  " } });
  expect(noName.status()).toBe(400);
  expect((await noName.json()).reason).toBe("beneficiary_required");
});

test("only a seller can post bank details", async ({ browser }) => {
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const res = await anon.request.post("/api/seller/bank-account", {
    data: { beneficiary_name: "x", account_number: "123456789012", ifsc: "HDFC0001234", bank_name: "y" }
  });
  expect(res.status()).toBe(403);
  await anon.close();
});
