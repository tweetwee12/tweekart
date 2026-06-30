# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Next.js dev server (localhost:3000) — Turbopack; `npm run dev:webpack` for the old bundler
npm run build        # Production build — runs ESLint + type-check; fails on any lint error
npm run typecheck    # tsc --noEmit
npm run lint         # eslint .
npm run test:e2e     # Playwright e2e (auto-starts dev server, reuses a running one)
npm run test:e2e:ui  # Playwright in UI mode

# Single e2e test
npx playwright test tests/e2e/customer.spec.ts
npx playwright test -g "name of test"
```

`build` runs lint and type-check as gates — a single lint **error** (e.g. an unescaped apostrophe) fails the whole build. See Conventions below.

## Big picture

Next.js 15 **App Router** + React 19 (RC), TypeScript, Tailwind, Supabase (Postgres + Auth + RLS), Cloudflare R2 storage, Razorpay payments. It is **one product surface with six role-scoped panels**, not separate apps. Roles: customer (B2C), B2B buyer, seller, agent, admin.

### Route groups enforce RBAC via layouts
URLs are unaffected by the `(group)` parens. Each group's `layout.tsx` is the access gate — it calls a `require<Role>()` guard and `redirect()`s on failure, so pages inside can assume the role:

- `app/(store)/` — public storefront; layout provides `TopNav` + `Footer` + `CartProvider`. **Put new public pages here** (e.g. `/about`, `/privacy`) to inherit chrome.
- `app/account/`, `app/(seller)/`, `app/(agent)/`, `app/(b2b)/`, `app/(admin)/` — role-gated. The admin layout calls `requireAdmin()` and redirects unauthenticated → `/login?next=…`, wrong-role → `/`.

Roles come from `user_profiles.role` + `status` (must be `active`). Guards live in `features/{admin,seller,agent,b2b}/auth.ts` and return discriminated unions `{ ok: true, userId } | { ok: false, reason }`.

### Three Supabase clients — pick deliberately
- `lib/supabase/server.ts` `supabaseServer()` — user-scoped, reads session from cookies, **respects RLS**. Default for server code.
- `lib/supabase/admin.ts` `supabaseAdmin()` — **service role, bypasses RLS**. Only call after a `require*()` guard has passed; never reaches the browser.
- `lib/supabase/client.ts` — browser client.
- `middleware.ts` refreshes the auth session on every request (Server Components can't write cookies; middleware rotates the token instead).

API routes return a consistent shape `{ ok: false, reason }`; map guard denials with `denyResponse(reason)` from `lib/api-guard.ts` (401 for `unauthenticated`, else 403).

### Feature-module pattern
Domain logic lives in `features/<domain>/`: `server.ts` (data access, marked `import "server-only"`), `types.ts`, `components/`, and `auth.ts` where the domain is role-gated. Prefer extending the relevant feature module over scattering queries into route files.

### Money & orders are re-derived in Postgres — keep TS in sync
Order placement and totals run as Postgres RPCs (`place_order`, `place_b2b_order`) defined in the SQL migrations. The TS constants in `lib/pricing.ts` (`GST_RATE`, `FREE_DELIVERY_THRESHOLD`, `DELIVERY_FEE`, `COD_MAX`, `PENDING_ORDER_TTL_MIN`) and `lib/policies.ts` (`RETURN_WINDOW_DAYS`, payout gating) **must match the SQL** — Postgres re-checks the same thresholds server-side and the two are the source of truth together. **Pricing is GST-inclusive**: the displayed price is what the customer pays; GST is *extracted* from it for invoicing, never added on top.

### CMS-driven homepage & footer
`cms_sections` rows drive content by `surface` (`home`, `footer`). `getHomeSections()` (`features/cms/queries.ts`) has **no fallback** — if the DB has no active `home` rows, the homepage renders empty. `getFooter()` **does** fall back to `components/Footer.defaults.ts` when no `footer` row exists. The homepage is ISR (`revalidate = 60`).

### Storefront must stay statically cached — never read cookies in the (store) render path
Reading cookies anywhere in a storefront server component (`cookies()`, `supabaseServer()`, `getAuthUserId()`) silently forces the **whole route tree dynamic** — no edge cache, every hit re-renders on a function (was ~2s TTFB; cached is ~0.25s). Keep it static/ISR:
- `app/(store)/layout.tsx` reads **no** auth. `CartProvider`/`WishlistProvider` take an **optional** `isAuth` prop — role-gated layouts pass `isAuth={true}`, the storefront omits it and the providers resolve auth client-side (`supabaseBrowser().auth.onAuthStateChange`).
- Storefront data uses the **cookieless** `supabasePublic()` client (RLS is off, so identical data): `getHomeSections`/`getFooter` (cached) and `listProducts`. Verify with the build route table — storefront pages should be `○` (ISR), not `ƒ`. `/products` & `/category/[slug]` are legitimately `ƒ` (they read `searchParams`).

### B2C / B2B channel split
Products carry `b2c_available` / `b2b_available` flags (migration `009`). The storefront product query filters `.eq("b2c_available", true)` (`features/products/queries.ts`), and B2B-only products 404 on the customer surface. A product invisible on the storefront is usually `b2c_available = false`, not a bug.

### Storage & payments
- **R2** (S3-compatible, `lib/r2.ts`): two buckets — a **public** one (product images, CMS banners; served via `R2_PUBLIC_BASE_URL`, whitelisted in `next.config.mjs` image hosts) and a **private** one (B2B payment receipts; read only via short-lived presigned GET URLs).
- **Razorpay** (`lib/razorpay.ts`) for online B2C; COD; B2B settles by bank transfer + receipt verification.

## Database & migrations

- `lib/supabase/schema.sql` is the canonical schema; numbered migrations in `lib/supabase/migrations/` layer changes (and define the order/payout/tax RPCs).
- **Migrations are NOT auto-applied** (no `supabase/migrations` dir; the build/deploy never runs them). Apply them manually via the Supabase CLI (project linked to ref `kdsiijtirjjtolacmknw`) or via the per-file `_dbtools/*.mjs` runner scripts. `_dbtools/` is gitignored and needs `pg` installed plus a local `_dbtools/conn.json` (DB credentials — never commit it).
- When changing money/order/return behavior, update both the SQL migration **and** the matching TS constants (see "Money & orders" above).

## Design system (binding)

The canonical brand/UI reference is `../Tweekart Design System/` (`README.md`, `SKILL.md`, `colors_and_type.css`). Read it before building UI. Tailwind maps tokens to CSS vars (`tailwind.config.ts` → `var(--tk-*)`); **don't invent tokens** — extend the scale. Key locked rules:
- Orange (`#FF7A0F`) is for primary CTAs / focus rings **only** — never prices, success, or destructive actions.
- Prices are **green** (`#1FA463`); discount badges **red** (`#E63946`). These never swap.
- Currency `₹`, no space, lakh/crore grouping (`₹1,29,999`).
- Sentence case for UI; uppercase only for chips (`NEW`, `B2B`, `COD`). No emoji in product UI.
- Order status uses locked vocabulary: `Placed → Confirmed → Packed → Shipped → Delivered`, plus `Awaiting payment`, `Verifying receipt`, `Rejected`.

## Conventions

- ESLint enforces `react/no-unescaped-entities`: escape apostrophes/quotes in **JSX text** (`&apos;`, `&ndash;`, etc.). Apostrophes inside string props/literals are fine. This is a build-breaking error, not a warning.
- New public pages go under `app/(store)/` to inherit nav/footer/cart — and keep them cookie-free so they stay ISR (see "Storefront must stay statically cached").
- Dev runs on **Turbopack**, which enforces the CSS spec strictly: `@import` (e.g. the Google Fonts import in `app/globals.css`) must be the **first statement**, before `@tailwind`/any rule, or every page 500s.

## Deploy

Vercel (project `tweekart`, linked via `.vercel/`). `vercel` → preview; `vercel --prod` → production (aliased to **tweekart.com**). The Vercel CLI uploads the **local working directory**, so uncommitted changes ship too. No error-drain/monitoring integration is currently configured.

- Functions are pinned to **`bom1` (Mumbai)** in `vercel.json` (near users + Supabase). IDs live in `.vercel/repo.json` (`prj_F3PUwjdwxTeVZP3oHJ41ehALUdtS`, team `team_rmiu50iMXYSS6TCGACA0obao`); set them as `VERCEL_PROJECT_ID`/`VERCEL_ORG_ID` for non-interactive `npx vercel deploy [--prod] --token=…` runs.
- `ssoProtection = all_except_custom_domains`: preview `*.vercel.app` URLs sit behind Vercel SSO (curl → `/api/sso`), but tweekart.com is open. To curl a protected preview, send the project's Protection Bypass secret as header `x-vercel-protection-bypass: <secret>`.
