# Checkout WhatsApp OTP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require the delivery phone number on a B2C order to be verified by a WhatsApp-delivered one-time code before the order can be placed.

**Architecture:** A self-managed OTP lifecycle (we generate the code, store an HMAC of it, expire it, cap attempts) with delivery over WhatsApp via MSG91. Verified numbers are recorded per-user in `verified_phones` so a number is verified once and never again. The real enforcement is server-side at order placement (`createOrderFromCart` + `createBuyNowOrder`), which re-reads and normalizes `address.phone` and rejects unverified numbers; the checkout UI gate is convenience on top. An `OTP_MOCK=1` env mode makes the flow fully buildable/testable before the production WhatsApp template is approved.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Supabase Postgres (RLS disabled app-wide; isolation via explicit `user_id` filtering), MSG91 WhatsApp API, Node `crypto`, Playwright for tests.

**Reference spec:** `docs/superpowers/specs/2026-06-09-checkout-whatsapp-otp-design.md`

---

## Conventions this plan follows (read once)

- **No RLS.** New tables are created with RLS off (Postgres default); never queried from the browser; always filtered by `user_id` in server-only modules. Matches `schema.sql:627-644`.
- **DB column style** (from `schema.sql` `addresses`): `id uuid primary key default gen_random_uuid()`, `user_id uuid not null` (no FK), `created_at timestamptz not null default now()`, index `idx_<table>_user on <table> (user_id)`.
- **Migrations are applied manually** (CLAUDE.md). This plan writes the migration file and updates `schema.sql`; a human/agent applies it via the Supabase CLI or `_dbtools` runner. Tasks that depend on the tables note this.
- **No unit-test framework exists** — only Playwright. Pure-function tests are written as Playwright `test()` files under `tests/e2e/` using **relative imports** (Playwright does not resolve the `@/` alias) and run with `--project=chromium-mobile` (the `chromium` project depends on an auth `setup` that is known to time out).
- **API response shape:** `{ ok: true, ... }` / `{ ok: false, reason }`.
- **Design system:** orange = primary CTA/focus only; errors use `danger-50`/`danger-700`; success uses `success-50`/`success-700`; sentence case; no emoji.

---

## File structure

**Create:**
- `lib/phone.ts` — `normalizeIndianPhone()` (single source of truth for E.164 normalization).
- `lib/otp/code.ts` — `generateOtpCode()`, `hashOtpCode()`, `verifyOtpHash()` (pure crypto helpers).
- `lib/otp/whatsapp.ts` — `sendWhatsappOtp()` (Meta WhatsApp Cloud API delivery + `OTP_MOCK`).
- `features/checkout/phone.ts` — server module: `isPhoneVerified`, `createChallenge`, `verifyChallenge`, `listVerifiedPhones`.
- `app/api/checkout/phone/send-otp/route.ts` — POST send.
- `app/api/checkout/phone/verify-otp/route.ts` — POST verify.
- `features/checkout/PhoneVerifyGate.tsx` — client OTP UI used inside `AddressStep`.
- `lib/supabase/migrations/023_checkout_phone_verification.sql` — the two tables.
- `tests/e2e/phone-normalize.spec.ts` — pure-function tests.
- `tests/e2e/checkout-otp.spec.ts` — gate e2e (mock mode).

**Modify:**
- `lib/supabase/schema.sql` — add the two tables to canonical schema.
- `features/addresses/server.ts` — add `listAddressesWithVerification()`.
- `app/api/addresses/route.ts` — GET returns `phone_verified` per address.
- `features/checkout/AddressStep.tsx` — embed `PhoneVerifyGate`; block "Continue to payment" until the selected address phone is verified.
- `features/checkout/server.ts` — server gate in `createOrderFromCart` + `createBuyNowOrder`.
- `app/checkout/page.tsx` — handle `phone_not_verified` reason (route back to address step).
- `.env.local.example` — document new env vars.

---

## Task 1: Phone normalization

**Files:**
- Create: `lib/phone.ts`
- Test: `tests/e2e/phone-normalize.spec.ts`

- [ ] **Step 1: Write the failing test**

`tests/e2e/phone-normalize.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { normalizeIndianPhone } from "../../lib/phone";

test.describe("normalizeIndianPhone", () => {
  test("normalizes the common Indian formats to E.164", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91 98765 43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91-98765-43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("919876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("09876543210")).toBe("+919876543210");
  });

  test("rejects invalid numbers", () => {
    expect(normalizeIndianPhone("12345")).toBeNull();
    expect(normalizeIndianPhone("98765 4321")).toBeNull();      // 9 digits
    expect(normalizeIndianPhone("98765432101234")).toBeNull();  // too long
    expect(normalizeIndianPhone("abcdefghij")).toBeNull();
    expect(normalizeIndianPhone("")).toBeNull();
    expect(normalizeIndianPhone("5876543210")).toBeNull();      // must start 6-9
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/phone-normalize.spec.ts --project=chromium-mobile`
Expected: FAIL — `Cannot find module '../../lib/phone'`.

- [ ] **Step 3: Write minimal implementation**

`lib/phone.ts`:
```ts
// Single source of truth for turning a raw phone string into an E.164 Indian
// number (+91XXXXXXXXXX) or null if it isn't a valid 10-digit Indian mobile.
// Used identically on OTP send, on the verified-number lookup, and on the
// placement-time gate — any normalization mismatch between those breaks the
// feature, so they MUST all go through this function.
export function normalizeIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Keep digits only (drop spaces, dashes, parens, leading +).
  let digits = raw.replace(/\D/g, "");
  // Strip an international/STD prefix down to the bare 10-digit subscriber number.
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // Indian mobile numbers start with 6, 7, 8, or 9.
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/phone-normalize.spec.ts --project=chromium-mobile`
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
git add lib/phone.ts tests/e2e/phone-normalize.spec.ts
git commit -m "feat(checkout): add Indian phone E.164 normalization util"
```

---

## Task 2: Database migration

**Files:**
- Create: `lib/supabase/migrations/023_checkout_phone_verification.sql`
- Modify: `lib/supabase/schema.sql` (append the two tables)

- [ ] **Step 1: Write the migration**

`lib/supabase/migrations/023_checkout_phone_verification.sql`:
```sql
-- Checkout phone verification: WhatsApp OTP for the delivery number.
--
-- Adds two tables:
--   verified_phones       — a (user_id, phone) is verified once, forever.
--   phone_otp_challenges  — short-lived OTP challenges (HMAC of the code only).
--
-- No RLS: this codebase disables RLS app-wide (see schema.sql) and isolates
-- users via explicit user_id filtering in server-only code. These tables are
-- never read from the browser.
--
-- Idempotent. Run once.

create table if not exists verified_phones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,                       -- E.164, e.g. +919876543210
  verified_at timestamptz not null default now(),
  unique (user_id, phone)
);

create index if not exists idx_verified_phones_user on verified_phones (user_id);

create table if not exists phone_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,                       -- E.164
  code_hash text not null,                   -- HMAC-SHA256 of the 6-digit code
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_otp_user_phone
  on phone_otp_challenges (user_id, phone, created_at desc);
```

- [ ] **Step 2: Append the same tables to the canonical schema**

Add the identical two `create table` + index blocks to `lib/supabase/schema.sql`, in a new section near the `addresses` section:
```sql
-- =========================================================================
-- Checkout phone verification (WhatsApp OTP). See migration 023.
-- =========================================================================

create table if not exists verified_phones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,
  verified_at timestamptz not null default now(),
  unique (user_id, phone)
);

create index if not exists idx_verified_phones_user on verified_phones (user_id);

create table if not exists phone_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_otp_user_phone
  on phone_otp_challenges (user_id, phone, created_at desc);
```

- [ ] **Step 3: Apply the migration (manual)**

Migrations are not auto-applied. Apply `023_checkout_phone_verification.sql` against the linked Supabase project (ref `kdsiijtirjjtolacmknw`) via the Supabase CLI or a `_dbtools/*.mjs` runner. Verify in the SQL editor:
```sql
select count(*) from verified_phones;        -- expect 0
select count(*) from phone_otp_challenges;   -- expect 0
```
Expected: both return 0 (tables exist, empty).

- [ ] **Step 4: Commit**

```bash
git add lib/supabase/migrations/023_checkout_phone_verification.sql lib/supabase/schema.sql
git commit -m "feat(db): verified_phones + phone_otp_challenges tables (migration 023)"
```

---

## Task 3: OTP code crypto helpers

**Files:**
- Create: `lib/otp/code.ts`
- Test: `tests/e2e/otp-code.spec.ts`

- [ ] **Step 1: Write the failing test**

`tests/e2e/otp-code.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { generateOtpCode, hashOtpCode, verifyOtpHash } from "../../lib/otp/code";

const SECRET = "test-secret";

test.describe("otp code helpers", () => {
  test("generates a 6-digit numeric code", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  test("hash verifies the same code and rejects a wrong one", () => {
    const code = "123456";
    const hash = hashOtpCode(code, SECRET);
    expect(verifyOtpHash("123456", hash, SECRET)).toBe(true);
    expect(verifyOtpHash("654321", hash, SECRET)).toBe(false);
  });

  test("hash is not the plaintext code", () => {
    const hash = hashOtpCode("123456", SECRET);
    expect(hash).not.toContain("123456");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/otp-code.spec.ts --project=chromium-mobile`
Expected: FAIL — `Cannot find module '../../lib/otp/code'`.

- [ ] **Step 3: Write minimal implementation**

`lib/otp/code.ts`:
```ts
import crypto from "node:crypto";

// Crypto-strength 6-digit OTP. Uses rejection sampling so the distribution is
// uniform across 000000–999999 (no modulo bias).
export function generateOtpCode(): string {
  let n: number;
  do {
    n = crypto.randomBytes(4).readUInt32BE(0);
  } while (n >= 4_294_000_000); // largest multiple of 1e6 under 2^32
  return String(n % 1_000_000).padStart(6, "0");
}

// HMAC-SHA256 of the code under a server secret. We store only this hash, never
// the plaintext code.
export function hashOtpCode(code: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(code).digest("hex");
}

// Constant-time comparison of a candidate code against a stored hash.
export function verifyOtpHash(candidate: string, storedHash: string, secret: string): boolean {
  const expected = hashOtpCode(candidate, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/otp-code.spec.ts --project=chromium-mobile`
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add lib/otp/code.ts tests/e2e/otp-code.spec.ts
git commit -m "feat(checkout): OTP code generation + HMAC hashing helpers"
```

---

## Task 4: Meta WhatsApp Cloud API sender

**Files:**
- Create: `lib/otp/whatsapp.ts`

Calls the Meta WhatsApp Cloud API (Graph API) **directly** with your own app's
credentials — no third-party provider. It has no automated test (thin network
adapter gated by env); it is exercised end-to-end in mock mode by Task 10.

- [ ] **Step 1: Write the implementation**

`lib/otp/whatsapp.ts`:
```ts
import "server-only";

// Delivers a 6-digit OTP to a phone over WhatsApp via the Meta WhatsApp Cloud
// API (graph.facebook.com), using an approved "authentication"-category template.
//
// In OTP_MOCK mode (local/CI, or before the production WhatsApp template is
// approved) this is a no-op that reports success — the rest of the flow runs
// unchanged and the e2e suite uses the fixed mock code from features/checkout/phone.ts.
//
// Env:
//   OTP_MOCK=1                  — skip the real send
//   WHATSAPP_PHONE_NUMBER_ID    — the Cloud API phone-number ID (the sender)
//   WHATSAPP_ACCESS_TOKEN       — a System User / permanent access token
//   WHATSAPP_OTP_TEMPLATE       — approved authentication template name
//   WHATSAPP_TEMPLATE_LANG      — template language code (default "en")
//   WHATSAPP_GRAPH_VERSION      — Graph API version (default "v21.0")
export type SendResult = { ok: true } | { ok: false; reason: string };

export async function sendWhatsappOtp(phoneE164: string, code: string): Promise<SendResult> {
  if (process.env.OTP_MOCK === "1") return { ok: true };

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const template = process.env.WHATSAPP_OTP_TEMPLATE;
  const lang = process.env.WHATSAPP_TEMPLATE_LANG ?? "en";
  const version = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";
  if (!phoneNumberId || !accessToken || !template) {
    return { ok: false, reason: "whatsapp_not_configured" };
  }

  // Meta Cloud API wants the recipient as digits only (no leading "+").
  const to = phoneE164.replace(/^\+/, "");

  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: lang },
          // Authentication template: the body shows the code, and the
          // one-time-password (copy-code) button carries the same code.
          // Reconcile this shape with the EXACT template you got approved if
          // it differs (e.g. a plain template without the OTP button would
          // drop the second component).
          components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: code }]
            }
          ]
        }
      })
    });
    if (!res.ok) return { ok: false, reason: `whatsapp_http_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, reason: "whatsapp_network_error" };
  }
}
```

> Note for the implementer: the exact `components` shape depends on the template
> approved in your Meta WhatsApp Manager. The `OTP_MOCK` path is what the tests
> rely on; the live path must be reconciled with the real template before go-live
> (a production prerequisite already called out in the spec).

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add lib/otp/whatsapp.ts
git commit -m "feat(checkout): Meta WhatsApp Cloud API OTP sender with OTP_MOCK mode"
```

---

## Task 5: Server module — challenges & verification

**Files:**
- Create: `features/checkout/phone.ts`

Server-only data layer. DB-bound, so it is covered by the e2e in Task 10 rather
than a unit test.

- [ ] **Step 1: Write the implementation**

`features/checkout/phone.ts`:
```ts
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { normalizeIndianPhone } from "@/lib/phone";
import { generateOtpCode, hashOtpCode, verifyOtpHash } from "@/lib/otp/code";
import { sendWhatsappOtp } from "@/lib/otp/whatsapp";

const OTP_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;

function otpSecret(): string {
  const s = process.env.OTP_HMAC_SECRET;
  if (!s) throw new Error("OTP_HMAC_SECRET not configured");
  return s;
}

// Has THIS user already verified THIS number? `phone` may be raw; it is
// normalized here so callers don't have to.
export async function isPhoneVerified(userId: string, phone: string): Promise<boolean> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return false;
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("verified_phones")
    .select("id")
    .eq("user_id", userId)
    .eq("phone", normalized)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

// The set of this user's verified numbers (E.164), for annotating addresses.
export async function listVerifiedPhones(userId: string): Promise<Set<string>> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("verified_phones")
    .select("phone")
    .eq("user_id", userId);
  if (error) throw error;
  return new Set((data ?? []).map((r) => (r as { phone: string }).phone));
}

export type CreateChallengeResult =
  | { ok: true }
  | { ok: false; reason: "invalid_phone" | "throttled" | "send_failed" };

export async function createChallenge(userId: string, phone: string): Promise<CreateChallengeResult> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return { ok: false, reason: "invalid_phone" };

  // Already verified — nothing to send. Treat as success so the UI clears.
  if (await isPhoneVerified(userId, normalized)) return { ok: true };

  const sb = await supabaseServer();

  // Throttle: cap sends per user per rolling hour.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countErr } = await sb
    .from("phone_otp_challenges")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (countErr) throw countErr;
  if ((count ?? 0) >= MAX_SENDS_PER_HOUR) return { ok: false, reason: "throttled" };

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();

  const { error: insErr } = await sb.from("phone_otp_challenges").insert({
    user_id: userId,
    phone: normalized,
    code_hash: hashOtpCode(code, otpSecret()),
    expires_at: expiresAt
  });
  if (insErr) throw insErr;

  const sent = await sendWhatsappOtp(normalized, code);
  if (!sent.ok) return { ok: false, reason: "send_failed" };
  return { ok: true };
}

export type VerifyChallengeResult =
  | { ok: true }
  | { ok: false; reason: "invalid_phone" | "no_challenge" | "expired" | "too_many_attempts" | "invalid_code" };

export async function verifyChallenge(userId: string, phone: string, code: string): Promise<VerifyChallengeResult> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return { ok: false, reason: "invalid_phone" };

  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("phone_otp_challenges")
    .select("id, code_hash, expires_at, attempts")
    .eq("user_id", userId)
    .eq("phone", normalized)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;

  const challenge = data as { id: string; code_hash: string; expires_at: string; attempts: number } | null;
  if (!challenge) return { ok: false, reason: "no_challenge" };
  if (new Date(challenge.expires_at).getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };

  if (!verifyOtpHash(code, challenge.code_hash, otpSecret())) {
    await sb
      .from("phone_otp_challenges")
      .update({ attempts: challenge.attempts + 1 })
      .eq("id", challenge.id);
    return { ok: false, reason: "invalid_code" };
  }

  // Correct: consume the challenge and record the verified number (idempotent).
  await sb.from("phone_otp_challenges").update({ consumed_at: new Date().toISOString() }).eq("id", challenge.id);
  const { error: upErr } = await sb
    .from("verified_phones")
    .upsert({ user_id: userId, phone: normalized }, { onConflict: "user_id,phone" });
  if (upErr) throw upErr;
  return { ok: true };
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add features/checkout/phone.ts
git commit -m "feat(checkout): OTP challenge create/verify + verified-phone store"
```

---

## Task 6: API routes (send / verify)

**Files:**
- Create: `app/api/checkout/phone/send-otp/route.ts`
- Create: `app/api/checkout/phone/verify-otp/route.ts`

- [ ] **Step 1: Write send-otp**

`app/api/checkout/phone/send-otp/route.ts`:
```ts
import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { createChallenge } from "@/features/checkout/phone";

// POST /api/checkout/phone/send-otp  { phone }
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const phone = String(body?.phone ?? "");
  const result = await createChallenge(userId, phone);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
```

- [ ] **Step 2: Write verify-otp**

`app/api/checkout/phone/verify-otp/route.ts`:
```ts
import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { verifyChallenge } from "@/features/checkout/phone";

// POST /api/checkout/phone/verify-otp  { phone, code }
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const phone = String(body?.phone ?? "");
  const code = String(body?.code ?? "").replace(/\D/g, "").slice(0, 6);
  const result = await verifyChallenge(userId, phone, code);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add app/api/checkout/phone/send-otp/route.ts app/api/checkout/phone/verify-otp/route.ts
git commit -m "feat(checkout): send-otp + verify-otp API routes"
```

---

## Task 7: Annotate addresses with verification status

**Files:**
- Modify: `features/addresses/server.ts`
- Modify: `app/api/addresses/route.ts`

- [ ] **Step 1: Add `listAddressesWithVerification` to the addresses server**

Append to `features/addresses/server.ts` (keep existing imports; add the two new ones):
```ts
import { listVerifiedPhones } from "@/features/checkout/phone";
import { normalizeIndianPhone } from "@/lib/phone";

export type AddressWithVerification = Address & { phone_verified: boolean };

export async function listAddressesWithVerification(userId: string): Promise<AddressWithVerification[]> {
  const [addresses, verified] = await Promise.all([listAddresses(userId), listVerifiedPhones(userId)]);
  return addresses.map((a) => {
    const normalized = normalizeIndianPhone(a.phone);
    return { ...a, phone_verified: normalized != null && verified.has(normalized) };
  });
}
```

- [ ] **Step 2: Use it in the GET route**

In `app/api/addresses/route.ts`, change the import and the GET body:
```ts
import { createAddress, listAddressesWithVerification } from "@/features/addresses/server";
```
```ts
export async function GET() {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ items: [] }, { status: 401 });
  return NextResponse.json({ items: await listAddressesWithVerification(userId) });
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add features/addresses/server.ts app/api/addresses/route.ts
git commit -m "feat(checkout): expose phone_verified per address"
```

---

## Task 8: Server-side placement gate

**Files:**
- Modify: `features/checkout/server.ts`

The real anti-fraud boundary. Both order entry points re-read `address.phone` (as
fetched at placement time) and reject if it isn't verified for the user.

- [ ] **Step 1: Import the check**

Add to the imports at the top of `features/checkout/server.ts`:
```ts
import { isPhoneVerified } from "@/features/checkout/phone";
```

- [ ] **Step 2: Gate `createOrderFromCart`**

In `createOrderFromCart`, immediately after the existing
`if (!address) return { ok: false, reason: "address_not_found" };` line, insert:
```ts
  if (!(await isPhoneVerified(userId, address.phone))) {
    return { ok: false, reason: "phone_not_verified" };
  }
```

- [ ] **Step 3: Gate `createBuyNowOrder`**

In `createBuyNowOrder`, immediately after its
`if (!address) return { ok: false, reason: "address_not_found" };` line, insert the
identical block:
```ts
  if (!(await isPhoneVerified(userId, address.phone))) {
    return { ok: false, reason: "phone_not_verified" };
  }
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add features/checkout/server.ts
git commit -m "feat(checkout): reject orders whose delivery phone is unverified"
```

---

## Task 9: Checkout UI — verify gate

**Files:**
- Create: `features/checkout/PhoneVerifyGate.tsx`
- Modify: `features/checkout/AddressStep.tsx`
- Modify: `app/checkout/page.tsx`

- [ ] **Step 1: Write the gate component**

`features/checkout/PhoneVerifyGate.tsx`:
```tsx
"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";

// Inline WhatsApp-OTP gate for one address phone. Calls send/verify and reports
// success up so AddressStep can unlock "Continue to payment". The parent only
// renders this when the selected address is NOT yet verified.
export function PhoneVerifyGate({
  phone,
  onVerified
}: {
  phone: string;
  onVerified: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function send() {
    setPending(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/checkout/phone/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setError(
        data.reason === "throttled"
          ? "Too many attempts. Try again in a little while."
          : data.reason === "invalid_phone"
          ? "That phone number doesn't look valid."
          : "Couldn't send the code. Please try again."
      );
      return;
    }
    setSent(true);
    setNotice(`We sent a 6-digit code on WhatsApp to ${phone}.`);
  }

  async function verify() {
    if (code.length < 6) {
      setError("Enter the 6-digit code.");
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch("/api/checkout/phone/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setError(
        data.reason === "expired"
          ? "That code expired. Send a new one."
          : data.reason === "too_many_attempts"
          ? "Too many wrong tries. Send a new code."
          : data.reason === "no_challenge"
          ? "Send a code first."
          : "That code is incorrect. Try again."
      );
      return;
    }
    onVerified();
  }

  return (
    <div className="mt-3 rounded-md border border-orange-200 bg-orange-50 p-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck size={18} strokeWidth={1.75} className="text-orange-600 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-navy-800">
            Verify your delivery number on WhatsApp to continue.
          </p>

          {error && <p className="text-[12px] font-semibold text-danger-700 mt-2">{error}</p>}
          {notice && <p className="text-[12px] font-semibold text-success-700 mt-2">{notice}</p>}

          {!sent ? (
            <button
              type="button"
              onClick={() => void send()}
              disabled={pending}
              className="mt-2.5 h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 hover:bg-orange-600"
            >
              {pending ? "Sending…" : "Send code on WhatsApp"}
            </button>
          ) : (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit code"
                className="h-10 w-36 px-3 rounded-md border border-ink-300 text-sm tracking-[0.2em] font-mono outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => void verify()}
                disabled={pending || code.length < 6}
                className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 hover:bg-orange-600"
              >
                {pending ? "Verifying…" : "Verify"}
              </button>
              <button
                type="button"
                onClick={() => void send()}
                disabled={pending}
                className="text-[12px] font-bold text-orange-600 hover:text-orange-700 disabled:opacity-50"
              >
                Resend
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Wire it into `AddressStep`**

In `features/checkout/AddressStep.tsx`:

(a) Add the import and extend the local address shape with `phone_verified`. At the top:
```tsx
import { PhoneVerifyGate } from "./PhoneVerifyGate";
```
(b) Change the `addresses` state type so it carries verification. Replace the
`useState<Address[] | null>(null)` with a view type that includes the flag, and
add local state for numbers verified during this session:
```tsx
type AddressView = Address & { phone_verified?: boolean };
```
Update the `useState`:
```tsx
  const [addresses, setAddresses] = useState<AddressView[] | null>(null);
  const [justVerified, setJustVerified] = useState<Set<string>>(new Set());
```
(c) Add a helper that decides if the selected address is verified (either the API
said so, or it was verified this session by its phone), placed before `return`:
```tsx
  const selected = addresses?.find((a) => a.id === selectedId) ?? null;
  const selectedVerified =
    !!selected && (selected.phone_verified === true || justVerified.has(selected.phone));
```
(d) Render the gate under the selected unverified address. Inside the
`addresses?.map(a => { ... })` block, after the closing `</div>` of the address
text column but before the label closes, add:
```tsx
              {checked && a.phone_verified !== true && !justVerified.has(a.phone) && (
                <PhoneVerifyGate
                  phone={a.phone}
                  onVerified={() => setJustVerified((s) => new Set(s).add(a.phone))}
                />
              )}
```
(e) Block "Continue to payment" until verified. Change the continue button's
`disabled` and label:
```tsx
        disabled={!selectedId || !selectedVerified}
```
and its text:
```tsx
        {selectedVerified ? "Continue to payment" : "Verify your number to continue"}
        {selectedVerified && <ArrowRight size={16} strokeWidth={1.75} />}
```
(Currently the button always shows "Continue to payment" + arrow — wrap the arrow
as shown.)

- [ ] **Step 3: Handle `phone_not_verified` in the checkout page**

In `app/checkout/page.tsx`, inside `placeOrder`, the `if (!orderData.ok)` branch
currently handles `cart_invalid`/`cod_ineligible` then falls to a generic error.
Add a branch so an unverified phone routes the user back to the address step:
```ts
      if (orderData.reason === "phone_not_verified") {
        setStep(2);
        setServerError("Please verify your delivery number to place the order.");
        return;
      }
```
Place this immediately inside `if (!orderData.ok) { setPending(false); ... }`,
before the existing `cart_invalid` check.

- [ ] **Step 4: Typecheck + lint**

Run: `npm run typecheck && npm run lint`
Expected: no errors. (Watch for `react/no-unescaped-entities` — the copy above
uses no raw apostrophes in JSX text; keep it that way.)

- [ ] **Step 5: Commit**

```bash
git add features/checkout/PhoneVerifyGate.tsx features/checkout/AddressStep.tsx app/checkout/page.tsx
git commit -m "feat(checkout): WhatsApp OTP gate in address step"
```

---

## Task 10: Env docs + end-to-end test

**Files:**
- Modify: `.env.local.example`
- Create: `tests/e2e/checkout-otp.spec.ts`

- [ ] **Step 1: Document env vars**

Append to `.env.local.example`:
```bash
# --- Checkout phone verification (WhatsApp OTP via Meta Cloud API) ---
# Set OTP_MOCK=1 in local/CI to skip real WhatsApp sends and accept code 123456.
OTP_MOCK=1
# Required when OTP_MOCK is not set (production):
OTP_HMAC_SECRET=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_OTP_TEMPLATE=
WHATSAPP_TEMPLATE_LANG=en
WHATSAPP_GRAPH_VERSION=v21.0
```

> The implementer must also set `OTP_HMAC_SECRET` (any random string) in the
> actual `.env.local` so `verifyChallenge`/`createChallenge` don't throw, and set
> `OTP_MOCK=1` there for local runs.

- [ ] **Step 2: Make mock mode accept a fixed code**

Update `verifyChallenge` in `features/checkout/phone.ts` so mock mode accepts the
canonical test code without a real WhatsApp round-trip. Add, at the very top of
`verifyChallenge` (after the `normalizeIndianPhone` guard):
```ts
  // Mock mode: accept the canonical code and record the number directly. Keeps
  // e2e independent of a stored challenge / real WhatsApp send.
  if (process.env.OTP_MOCK === "1" && code === "123456") {
    const sb0 = await supabaseServer();
    const { error: upErr0 } = await sb0
      .from("verified_phones")
      .upsert({ user_id: userId, phone: normalized }, { onConflict: "user_id,phone" });
    if (upErr0) throw upErr0;
    return { ok: true };
  }
```

- [ ] **Step 3: Write the e2e test**

`tests/e2e/checkout-otp.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers/auth";

// Self-contained (logs in within each test) — run with --project=chromium-mobile,
// matching the other mobile specs. Uses page.request so calls carry the logged-in
// session cookies. Verifies the server gate directly via the API.
//
// Requires: migration 023 applied to the linked Supabase project, the seeded
// customer test user, and OTP_MOCK=1 + OTP_HMAC_SECRET set in the dev server env.
test.describe("checkout phone OTP gate", () => {
  test("verify-otp accepts the mock code and records the number", async ({ page }) => {
    await loginAs(page, "customer");
    const phone = "+919876500001";

    const verify = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect(verify.ok()).toBeTruthy();
    expect((await verify.json()).ok).toBe(true);

    // Re-verifying the same number is idempotent (still ok).
    const again = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect((await again.json()).ok).toBe(true);
  });

  test("verify-otp rejects a wrong code", async ({ page }) => {
    await loginAs(page, "customer");
    const res = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone: "+919876500002", code: "000000" }
    });
    expect((await res.json()).ok).toBe(false);
  });
});
```

> This follows the self-contained `--project=chromium-mobile` pattern (logs in
> per test via `loginAs`), NOT the `storageState`/`setup` pattern — the mobile
> project has no setup dependency and the setup login is known to time out. It
> uses `page.request` (shares the logged-in cookies), not the standalone
> `request` fixture (which would be unauthenticated).

- [ ] **Step 4: Run the e2e test**

Ensure `OTP_MOCK=1` and `OTP_HMAC_SECRET=anything` are set in `.env.local`, the
dev server can start, the seeded customer test user exists, and migration 023 has
been applied. Then:

Run: `npx playwright test tests/e2e/checkout-otp.spec.ts --project=chromium-mobile`
Expected: PASS (2 passed). The wrong-code case returns `{ ok: false }`; the mock
code returns `{ ok: true }`.

- [ ] **Step 5: Full gate check + commit**

Run: `npm run typecheck && npm run lint`
Expected: clean.

```bash
git add .env.local.example features/checkout/phone.ts tests/e2e/checkout-otp.spec.ts
git commit -m "test(checkout): mock-mode OTP gate e2e + env docs"
```

---

## Final verification

- [ ] Migration 023 applied to the linked Supabase project (both tables exist).
- [ ] `npm run typecheck` clean.
- [ ] `npm run lint` clean.
- [ ] `npx playwright test tests/e2e/phone-normalize.spec.ts tests/e2e/otp-code.spec.ts --project=chromium-mobile` passes.
- [ ] `npx playwright test tests/e2e/checkout-otp.spec.ts --project=chromium-mobile` passes (mock mode).
- [ ] Manual smoke (mock mode): add an address with an unverified number → checkout → "Continue to payment" is disabled → send code → enter `123456` → button unlocks → order places. Add a second order with the same number → no gate shown.
- [ ] Confirm both cart checkout and `?buy_now=` checkout show the gate (both use `AddressStep`).

## Production go-live checklist (out of band — not part of this build)

- [ ] Meta-verified WhatsApp Business Account + approved "authentication" template in Meta WhatsApp Manager; a permanent (System User) access token.
- [ ] Set `OTP_MOCK` to unset/`0`, and set `OTP_HMAC_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_OTP_TEMPLATE`, `WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_GRAPH_VERSION` in Vercel env.
- [ ] Reconcile the `sendWhatsappOtp` components with the exact approved template.
