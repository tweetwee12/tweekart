# Checkout WhatsApp OTP — delivery-number verification

**Date:** 2026-06-09
**Status:** Approved design — ready for implementation plan
**Surface:** B2C storefront checkout only

## Problem

Anyone can place an order (including Cash-on-Delivery) with an arbitrary phone
number on the delivery address. Fake or unreachable numbers produce undeliverable
orders, wasted COD logistics, and noise. We want to prove the delivery phone is a
real, reachable number before an order is placed.

## Goal

Before a B2C order is placed, the **delivery phone number on the selected address**
must be verified by a one-time code delivered over **WhatsApp**. Once a given user
has verified a given number, they are never asked to verify that number again.

## Scope

**In scope**
- B2C checkout: both the cart checkout (`createOrderFromCart`) and buy-now
  checkout (`createBuyNowOrder`).
- OTP delivery over **WhatsApp only**, via the **Meta WhatsApp Cloud API** directly (no third-party provider).
- Verify **all** orders (COD and prepaid), not just COD.
- Per-user "verify a number once, forever" — no re-verification of a number the
  same user already verified.

**Out of scope (deliberate cuts)**
- **Phone as a login / signup method.** The original request mentioned "login
  signup," but it was scoped down to checkout delivery verification. Email,
  Google, and password login are untouched.
- **B2B checkout** (`features/b2b/*`).
- **SMS / voice channels.** WhatsApp only. Architecture leaves room to add a
  channel later but we are not building it now.

## Key decisions

| Decision | Choice | Rationale |
|---|---|---|
| Channel | WhatsApp only (Meta Cloud API, direct) | User choice. Better UX (copy-code button), cheaper per message, no DLT. Uses the user's own Meta app credentials. |
| OTP lifecycle | **Self-managed** (we generate/store/verify) | We deliver via a WhatsApp template through the Cloud API, so we own code generation, hashing, expiry, and attempt limits. |
| Which orders | All orders | User choice. Maximum assurance. |
| Re-verification | Once per (user, number), forever | User choice. Cheapest, lowest friction. |
| `verified_phones` keying | Per-user `(user_id, phone)` | A user cannot skip OTP by typing a number another user verified. |
| Enforcement layer | TypeScript, at order placement | Threat model is fake/unreachable orders, not adversaries hand-crafting RPC calls. TS check is adequate; documented so it can be moved into the RPC later if desired. |

## Prerequisites (production go-live blockers — not build blockers)

WhatsApp-only cannot send a real code in production until:
1. A **WhatsApp Business Account (WABA)** is verified through Meta Business.
2. An **approved "authentication"-category template** (with the copy-code button)
   exists in Meta WhatsApp Manager, with a variable slot for the 6-digit code,
   plus a permanent (System User) access token and the phone-number ID.

The build does **not** wait on these. An `OTP_MOCK=1` environment mode makes
`send-otp` a no-op and `verify-otp` accept the fixed code `123456`, so the full
flow is buildable and testable now and goes live when the template is approved.

DLT registration is **not** required (that is an SMS-only requirement).

## Data model

Two new tables (canonical schema in `lib/supabase/schema.sql`; delivered as a
numbered migration in `lib/supabase/migrations/`). Migrations are applied
**manually** (see CLAUDE.md) — this design does not auto-apply them.

### `verified_phones`
| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `user_id` | uuid | FK `auth.users(id)` on delete cascade |
| `phone` | text | **E.164-normalized** (`+91XXXXXXXXXX`) |
| `verified_at` | timestamptz | default `now()` |
| | | `unique (user_id, phone)` |

**No RLS** — this codebase disables RLS on every table (schema.sql:627-644) and
isolates users via explicit `.eq("user_id", userId)` filtering in server-only
modules. These tables follow the same convention: created with RLS off (Postgres
default), never queried from the browser, always filtered by `user_id`.

### `phone_otp_challenges`
| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `user_id` | uuid | FK `auth.users(id)` on delete cascade |
| `phone` | text | E.164-normalized |
| `code_hash` | text | HMAC-SHA256(code) with a server secret — never store plaintext |
| `expires_at` | timestamptz | `now() + 10 min` |
| `attempts` | int | default 0, capped at 5 |
| `consumed_at` | timestamptz null | set when a correct code is accepted |
| `created_at` | timestamptz | default `now()`; also used for send throttling |

No RLS (same convention as above). `code_hash` is an HMAC (not the plaintext
code), is never selected into any API response, and the table is only ever read
from server-only code filtered by `user_id`.

Index: `(user_id, phone, created_at desc)` for "latest live challenge" lookups
and for counting recent sends.

## Components

### `lib/phone.ts`
`normalizeIndianPhone(raw: string): string | null` — single source of truth for
turning a stored/entered phone into E.164 (`+91XXXXXXXXXX`) or `null` if invalid.
Handles spaces, dashes, leading `+91`, `91`, `0`, and bare 10-digit input. Used
identically on verify-write, on the placement-time comparison, and anywhere the
two are compared. (Normalization mismatch is the classic bug in this feature —
`validateAddress` currently stores raw phones with spaces/dashes allowed.)

### `lib/otp/whatsapp.ts`
Thin server-only wrapper that sends a WhatsApp template message containing the
code via the Meta WhatsApp Cloud API (`graph.facebook.com`). Env:
`WHATSAPP_PHONE_NUMBER_ID` (sender), `WHATSAPP_ACCESS_TOKEN`,
`WHATSAPP_OTP_TEMPLATE` (template name), `WHATSAPP_TEMPLATE_LANG`,
`WHATSAPP_GRAPH_VERSION`, `OTP_HMAC_SECRET`. Honors `OTP_MOCK=1` (returns success
without calling Meta). Exposes
`sendWhatsappOtp(phone, code)`.

### `features/checkout/phone.ts` (server-only)
- `isPhoneVerified(userId, phone): Promise<boolean>` — normalized lookup in
  `verified_phones`.
- `createChallenge(userId, phone): Promise<{ ok } | { ok:false; reason }>` —
  throttle check (max ~5 sends/user/hour via `created_at` count), generate code,
  store hash, send via WhatsApp.
- `verifyChallenge(userId, phone, code)` — find latest live (unconsumed,
  unexpired, attempts < cap) challenge, compare hash, bump attempts; on success
  mark consumed and upsert `verified_phones`.

### API routes (auth required; map guard denials with `denyResponse`)
- `POST /api/checkout/phone/send-otp` `{ phone }` → normalize → `createChallenge`.
  Returns `{ ok: true }` on success, or `{ ok: false, reason: "throttled" }` when
  the per-user hourly send cap is hit.
- `POST /api/checkout/phone/verify-otp` `{ phone, code }` → `verifyChallenge`.
  Returns `{ ok: true }` or `{ ok: false, reason }` (`invalid_code`, `expired`,
  `too_many_attempts`, `throttled`).

### `PhoneVerifyGate` (client component)
Slots into the existing `features/checkout/AddressStep.tsx`. The "Continue to
payment" button is disabled while the selected address's phone is unverified.
A "Verify number" action opens an inline panel: send code → 6-digit input
(reuse the email-OTP input styling) → verify → resend (respecting throttle).
Styling follows the design system: orange primary CTA, `danger-50` errors,
`success-50` notices, sentence case, `₹`/status vocab unaffected.

The addresses API (`GET /api/addresses`) returns a `phone_verified` boolean per
address (computed from `verified_phones`), so already-verified numbers render no
gate and "Continue to payment" is enabled immediately.

## The enforcement gate (the actual anti-fraud property)

Client UI is convenience; the real gate is server-side at order placement:

- In **both** `createOrderFromCart` and `createBuyNowOrder` (`features/checkout/server.ts`):
  after resolving the address, re-read `address.phone`, normalize it, and call
  `isPhoneVerified(userId, normalizedPhone)`. If false, return
  `{ ok: false, reason: "phone_not_verified" }` before calling the placement RPC.
- The check uses the phone **as read at placement time**, never a client-sent
  "verified" flag and never the phone captured at verification time. This closes
  the "verify number X, then edit the address to Y, then place to unverified Y"
  hole.
- The client surfaces `phone_not_verified` by routing the user back to the gate.

### Both UIs
Buy-now checkout must show the same gate. If the buy-now checkout reuses
`AddressStep`, no extra work. If it has its own address flow, add the gate there
too — otherwise buy-now users hit a server rejection with no OTP prompt.
(Implementation plan confirms which.)

## Error handling

- Invalid / mistyped code → `invalid_code`, inline error, allow retry until cap.
- Expired challenge → `expired`, offer resend.
- Attempts exceeded → `too_many_attempts`, force a new send.
- Send throttled → `throttled`, friendly "try again shortly" copy.
- WhatsApp (Meta) send failure → surface a retryable error; do not mark anything verified.
- All copy follows the design system (no emoji, sentence case, danger/success tokens).

## Testing

- **Unit:** `normalizeIndianPhone` — spaces, dashes, `+91`, `91`, leading `0`,
  bare 10-digit, too short/long, non-numeric.
- **Unit:** `verifyChallenge` — wrong code bumps attempts; correct code consumes
  and writes `verified_phones`; expired/over-cap rejected.
- **E2E** (`OTP_MOCK=1`, `npx playwright test --project=chromium-mobile`):
  1. Checkout with an unverified number is blocked at the gate; send → enter
     `123456` → verify → order places.
  2. A number already in `verified_phones` shows no gate and checks out directly.

## Out-of-scope notes carried for the reviewer

- Per-user keying (vs global) accepted.
- TS-layer enforcement (vs Postgres RPC) accepted for this threat model.
- Phone login/signup explicitly dropped.
- **Anon-key bypass consciously accepted.** RLS is off app-wide (schema.sql:631),
  so a client holding the public anon key could `insert` directly into
  `verified_phones` and skip OTP. This matches the existing app posture and the
  TS-enforcement decision. The realistic threat here is ordinary customers placing
  fake/unreachable COD orders through the normal UI — which the gate still
  mitigates. Hardening (RLS suite, or moving the gate into the `place_order` RPC)
  is deferred with the rest of the app's RLS work, not added for this feature.
