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

Roles come from `user_profiles.role` + `status` (must be `active`). Guards live in `features/{admin,seller,agent,b2b}/auth.ts` and return discriminated unions `{ ok: true, userId } | { ok: false, reason }`. `requireAdmin`/`requireSeller` also return a `displayName` (from the auth user they already fetch — `lib/display-name.ts`) for the panel's account card; no extra round-trip.

### Admin & seller run on the shared panel shell
`components/panel/PanelShell.tsx` is the chrome for both: a **navy rail fixed to the left from `md` up** (brand, grouped nav, "Back to store", account card + sign-out), a sticky 64px white top bar (page title, Ctrl/⌘-K page search), and the page on the light canvas. Below `md` the rail is an off-canvas drawer behind the top bar's hamburger. The other panels (agent, b2b, account) still use their own chrome.
- Icons are React components and **cannot cross the RSC boundary**, so each panel declares its nav in a Client Component — `features/admin/components/AdminPanel.tsx`, `features/seller/components/SellerPanel.tsx` — and the server layout only passes `user`. A nav defined in a Server Component throws "Functions cannot be passed directly to Client Components".
- Exactly one nav item highlights: the **longest** href that prefix-matches the path, so `/seller/products/master-sheet` does not also light up `/seller/products`.
- The shell owns the `<main>` landmark; layouts must not wrap it in another one. Chrome carries `data-panel-nav` / `-topbar` / `-main` / `-content`, which `globals.css` hides in `@media print` (invoices and shipping labels print full-width). Anything `sticky` inside a panel needs `top-20` or more to clear the top bar.
- KPI cards are `components/panel/StatCard.tsx` (icon tile, figure, `DeltaChip`, sparkline, optional progress) with `PageHeader` above them. The seller's `MetricCard` is a thin wrapper that reads a `MetricDelta` into it.

### Supabase clients — the database only trusts the server (migration 066)
Client roles (`anon`, `authenticated`) have **no table or function access** — RLS is on for every table and their grants are revoked. The browser holds the anon key and the user's session token and can call Supabase's REST API directly, so anything those roles could do, anyone could do. Authorisation lives in the `require<Role>()` guards, and only the server runs them.
- `lib/supabase/server.ts` `supabaseServer()` — default for server code. `.auth` uses the cookie session (getUser, sign-in); **`.from()`/`.rpc()` run as the service role**. The database filters nothing for you: scope every query by the user id a guard returned, never by an id from the request.
- `lib/supabase/admin.ts` `supabaseAdmin()` — service role, cookieless (safe inside `unstable_cache`). Same data access as above; use it where there is no request/cookies.
- `lib/supabase/public.ts` `supabasePublic()` — anon key, no session. Can **only** read the storefront catalogue: `products` (visible + approved rows), `brands`, `categories` (not `commission_pct`), active `cms_sections`. Anything else is refused.
- `lib/supabase/client.ts` — browser client. **Auth only** (sign-in, session state); it cannot read or write tables. The Android app is the same: Supabase for auth, `/api/*` for data.
- `middleware.ts` refreshes the auth session on every request (Server Components can't write cookies; middleware rotates the token instead).
- `tests/e2e/db-lockdown.spec.ts` hits the REST API with the public key and fails if any of this regresses.

API routes return a consistent shape `{ ok: false, reason }`; map guard denials with `denyResponse(reason)` from `lib/api-guard.ts` (401 for `unauthenticated`, else 403).

### Feature-module pattern
Domain logic lives in `features/<domain>/`: `server.ts` (data access, marked `import "server-only"`), `types.ts`, `components/`, and `auth.ts` where the domain is role-gated. Prefer extending the relevant feature module over scattering queries into route files.

### Money & orders are re-derived in Postgres — keep TS in sync
Order placement and totals run as Postgres RPCs (`place_order`, `place_b2b_order`) defined in the SQL migrations. The TS constants in `lib/pricing.ts` (`GST_RATE`, `FLAT_DELIVERY_FEE`, `MAX_PARCEL_DELIVERY_FEE`, `COD_MAX`, `PENDING_ORDER_TTL_MIN`) and `lib/policies.ts` (`RETURN_WINDOW_DAYS`, payout gating) **must match the SQL** — Postgres re-checks the same thresholds server-side and the two are the source of truth together. **Pricing is GST-inclusive**: the displayed price is what the customer pays; GST is *extracted* from it for invoicing, never added on top.

### One order, one parcel per seller (migration 067)
- `order_consignments` holds each (order, seller) parcel: its own fulfilment status, delivery charge, who pays the courier, and dates. `order_items.fulfilment_status` mirrors it for queries. **`orders.status` is a roll-up** (the least advanced live parcel), maintained by triggers — sellers move only their own parcel (`features/shipping/consignments.ts`). A status set on the order itself (admin override, payment, expiry, cancel) cascades to every parcel. Seller-facing status = `effectiveStatus(order.status, parcel status)`.
- **Delivery is charged per parcel at the courier's rate** (`features/shipping/pricing.ts`), quoted from the seller's pickup pincode to the delivery address for that parcel's box. No free-delivery threshold; an unquotable parcel costs `FLAT_DELIVERY_FEE`; a parcel of all-`free_delivery` listings is free to the customer and its courier charge is deducted from the seller's payout (`seller_payable_amount`). The server passes the quote to `place_order`/`place_buy_now_order` as `p_delivery` — never from the client. Shipping labels and courier bookings split money with `parcelMoney()` so the COD amount on the box is what Ekart collects.
- **Courier: Ekart Elite, direct** (`lib/ekart.ts`, spec in `docs/ekart/`; replaced Shiprocket 2026-09-18). Rates come from `/data/v3/serviceability` (GST-inclusive, COD fee = 2% min ₹30, so COD quotes need the amount). Booking (`features/shipping/booking.ts`) creates the shipment against the seller's Ekart pickup alias, registered lazily via `/api/v2/address` (`features/shipping/pickup.ts`); labels are proxied from Ekart at `/api/shipments/[id]/label`. **There is no Ekart staging — every create/cancel is a real shipment.** Weight is grams, sizes cm.
- Tracking: Ekart's `track_updated` webhook (`/api/courier/ekart?key=EKART_WEBHOOK_KEY`, registered with `_dbtools/ekart-webhook.mjs --register` after deploy) and a daily cron (`/api/cron/sync-tracking`) move parcels to Shipped/Delivered. **Every update is kept** in `shipment_events` (migration 069, deduped on shipment+status+time), and order pages refresh a parcel from Ekart when its tracking is >15 min old (`getOrderTracking(..., { refresh: true })`). Customer, seller and admin order pages all render the same `TrackingTimeline`.
- **Every product needs a package size** (box L×W×H + weight): `validateProductDraft` requires it on every create/edit, and `/api/admin/products/[id]/approve` refuses without one. Listings that predate the rule stay live at `FLAT_DELIVERY_FEE`; sellers fix them at `/seller/products/package`, which writes only the package (`POST /api/seller/products/[id]/package`) and — like `/stock` — does **not** send the listing back to review (a full seller edit does). Admin: Products → "No package size" tab. The product form's package section shows a live delivery estimate (`DeliveryEstimate` → `/api/seller/shipping-estimate`, admin: `/api/admin/shipping-estimate?seller_id=`; `features/shipping/estimate.ts`) from the seller's pickup pincode to sample destinations, pay-online and COD, with the buyer's total.
- **With Ekart connected, sellers do not move parcels by hand past "accepted"** (`sellerTransitions()` in `consignments.ts`): Accept (placed→confirmed) → "Ready to ship" books Ekart (→ packed, tracking id, label) → shipped/delivered come only from Ekart. Cancelling a booking returns the parcel to confirmed. Admin status overrides still work. The manual chain applies only when Ekart is not configured (local dev).

### Seller GSTIN is verified with the government, and locked (migration 070)
A seller application **requires a GSTIN**, and a typed one counts for nothing — it must be one that account proved through **GSTN's own taxpayer OTP handshake**. There is no API that tells a third party "this GSTIN is theirs": the public Search Taxpayer lookup answers for *any* GSTIN (so it is preview only, never proof), and the OTP is GSTN's, not ours.
- The handshake is two calls to `{gsp}/taxpayerapi/v1.0/authenticate` — `OTPREQUEST` then `AUTHTOKEN` — with a per-handshake AES-256 "app key" RSA-sealed to GSTN, the OTP AES-encrypted under it, and the returned `sek` decrypted to prove the reply is ours (`lib/gst/crypto.ts`; ECB and PKCS1 are mandated by the spec, not a choice). The `gstin`/`state-cd` headers are what bind the proof to *that* registration. **The auth token is deliberately not persisted** — we have no business filing anyone's returns.
- **The seller must switch on `My Profile → Manage API Access` at gst.gov.in first**, or GSTN refuses the OTP. That is why the modal (`components/GstVerifyField.tsx`) is a 3-step wizard, not one code box. We ask for their GST **username** only, never a password.
- **Reaching those endpoints needs a GSP** (signed GSTN agreement, whitelisted static IPs). `lib/gst/provider.ts` is a one-interface adapter boundary so the GSP is an env change: `GSTN_BASE_URL` + `GSTN_CLIENT_ID`/`_SECRET`/`_PUBLIC_KEY`, plus `GSTN_EXTRA_HEADERS` (JSON) for the reseller's own auth headers. Unset → `lib/gst/providers/mock.ts` (accepts `123456`), which keeps dev and Playwright working and is **refused outside development** by `isTrustworthyVerification`.
- **The locks are database constraints, not app checks** (`gst_verifications`): `primary key (user_id)` = one GSTIN per account forever (a second, different one is refused — re-proving the same one is an allowed refresh), `unique (gstin)` = one account per GSTIN. `features/seller/gst.ts` re-checks both only to produce a decent error. `submitSellerProfileChange` refuses to change **or remove** a verified GSTIN (`gst_locked`/`gst_locked_removal`) — support is the way out, not the edit queue.
- `gst_verification_sessions` holds the app key between the two calls (serverless has no memory between them); ~10 min TTL, 5 attempts, deleted on success. Never returned to any client.

### GSTR-8 / TCS — `/admin/gst` is a working sheet, not a ledger
Tweekart is an **e-commerce operator**, so it owes a monthly GSTR-8 under **section 52** reporting the TCS collected on supplies sellers make through the platform, due the 10th. **TCS is withheld** since migration 075: `order_consignments.tcs_amount` is stamped when a parcel's lines land and `seller_payable_amount` deducts it alongside commission and courier, so the dashboard reports tax actually held, not an estimate.
- `features/admin/server/gstr8.ts` derives Table 3: one row per **(seller GSTIN × POS)**, which is how the return is keyed — POS comes from `orders.address_snapshot.state`. Its header comments list every assumption (counted on `placed_at`; all B2C customers treated as unregistered since no customer GSTIN is collected; B2B excluded because there Tweekart is the supplier of record, not the operator; taxable value extracted from the GST-inclusive line total; delivery excluded).
- **`COMPANY_GSTIN` is the operator's own section-52 registration** and its first two digits decide IGST vs CGST+SGST on every row. Unset, the page lists supply values but leaves **every tax column blank rather than guess** — a wrong split puts tax under the wrong head. It is currently unset in Vercel, so production shows exactly that.
- Rates in `lib/tcs.ts`: 1% before **10 July 2024**, 0.5% after (`0.25 + 0.25` intra-state). A period straddling that date is flagged. `splitTcs()` derives both halves from the rounded total so CGST always equals SGST, which the portal enforces.
- `lib/gst-state-codes.ts` maps state names to POS codes, with a separator-insensitive fallback because `addresses.state` is **free text** — real orders carry `WESTBENGAL`, `W` and `Uluberia` (a city). Unmappable values are flagged per row, never guessed.
- **Known gaps, both surfaced on the page**: returns are recorded per *order* (`returns.refund_amount`) with no seller or item attribution, so returned value cannot be netted off a seller's row and the net is overstated; and any row without a tax split is excluded from the totals, which the TCS tile states as a rupee figure so the headline cannot silently understate.
- Two seller accounts sharing one GSTIN collide on (GSTIN, POS) and the portal refuses the upload — the page detects it. That is the concrete harm the one-account-per-GSTIN lock of migration 070 prevents.
- **`/admin/gst/utility` is the portal's offline utility rebuilt** (migration 073): all nine of the workbook's sheets in its own order — Read Me, the four data sheets as editable grids column-for-column with the .xlsm v7.7, both Suppliers Master lists, and a read-only Master sheet of the code lists (the header shows each spreadsheet column letter on purpose), the Home sheet's GSTIN + period, and its Validate / Generate JSON actions. `lib/gstr8/validate.ts` reimplements the macro's rules **with its exact wording**, and is shared client/server — the grid marks cells as you type, the API re-runs the same module before any save or export. Drafts live in `gstr8_drafts`, one row per (operator GSTIN, FY, month), as **jsonb**: they are a document being drafted, not queryable records, and GSTN adds sheets and columns between releases. "Fill Table 3 from orders" bridges from the derived page and **replaces** Table 3 rather than appending, so running it twice cannot double a month.
- The two **Suppliers Master** sheets are real tabs (migration 074, `gstr8_suppliers`), not a hidden autocomplete: RD imports from `sellers` in one press and stays editable, UNRD is entirely manual because **an enrolment number for an unregistered supplier is recorded nowhere else in this database**. GSTIN columns pick from RD, enrolment columns from UNRD, both as free-text datalists so a pasted identifier still works.
- **The monthly draft prepares itself.** `/api/cron/gstr8-draft` runs on the **1st** (`vercel.json`) and fills the previous month's Table 3 from orders, so the return due on the 10th is a review rather than data entry. It **never overwrites a period with any rows in it** — that is somebody's work in progress — and never generates JSON or files anything. Runs are written to `audit_logs` with `source: "cron"`.
- **Generate JSON** (`/api/admin/gst/export`, `gstr8-json.ts`) writes the portal's upload file directly, replacing the Excel utility. Key names come from that utility's own VBA generator; **where `pos` sits is the one unconfirmed part** (the VBA fragments that decompress read pre-7.4 columns). Verify by importing the file back into the offline utility — the button's help text says so. It writes an audit entry, and gates on `row.blockers`, **not** `row.issues`: an unverified GSTIN is our KYC control, not the portal's, and gating on it would export nothing.

### Deleting a seller account (migration 072)
`/admin/sellers` → **Delete**, next to Suspend. All the data work is one Postgres function, `delete_seller_account()`, because **nothing in this database has a foreign key to `sellers`, `user_profiles` or `auth.users`** — Postgres neither cascades nor blocks, so ~20 tables have to be cleared by hand and a half-finished delete would leave products with no owner. `DELETE /api/admin/sellers/[id]` adds only what SQL can't: `requireAdmin()`, a typed-business-name confirmation (**re-checked server-side**, not just in the dialog), and deleting the Supabase Auth user, which lives outside the database.
- **A seller who has ever sold is refused** — `409 has_sales`, nothing touched. Their `order_items`/consignments/`b2b_order_items`/`payouts` are the financial record: a GST invoice must carry the supplier's legal name and GSTIN, and `features/shipping/booking.ts` reads `business_name` + `gst_number` off `sellers` for the label. The dialog shows what is holding them and points at Suspend. On this database that is 17 of 104 sellers.
- **The login is a separate question.** A seller who also shopped here (an order, B2B order or return) keeps their login, demoted to `customer`; one with no history of its own is removed outright, auth user included. `keeps_login` in the result says which happened.
- The audit entry (`action: 'seller_delete'`) carries per-table row counts, because afterwards it is the only record the seller existed.
- `node _dbtools/apply-072.mjs` rehearses both paths against real rows inside a transaction it always rolls back, and asserts no orphans are left anywhere. `tests/e2e/seller-delete.spec.ts` covers the guards only — dev and prod share one database, so it never deletes anything.

### HSN/SAC master, keyword search and per-code GST rates (migration 076)
`hsn_codes` holds the official CBIC master — 21,933 HSN + 681 SAC codes — imported from the government spreadsheet by `node _dbtools/import-hsn.mjs "<xlsx>"` (re-runnable; refreshes descriptions and **never** overwrites admin rate work). Admin → **HSN manager** (`/admin/hsn`) searches it and sets a GST rate per code.
- **Search had to be more than description matching.** The official text is customs language: a laptop is a "PORTABLE AUTOMATIC DATA PROCESSING MACHINE" and "keyboard" finds pipe organs. So `hsn_codes.keywords` is a curated everyday-language column in the same tsvector, seeded by the importer from the **category names** of listings already on each code (not product names — "Coconut Glory Wireless Mouse" would teach the index that coconut means 8471), and edited in the manager. `search_hsn_codes()` splits digits (prefix, shortest code first) from words (full text, then a substring pass for half-typed words), breaking ties towards codes in use and codes already rated.
- **`parent_description`**: 14,709 of the HSN rows are 8-digit leaves described as just "OTHER"; the meaning is one level up, so search returns the nearest ancestor whose description is not itself a bare "OTHER".
- **Rates are never derived.** The CBIC master has no rate column and there is no free authoritative feed, so `gst_rate_pct` starts NULL and an admin fills it in — guessing a rate would be inventing tax advice. `gst_rate_for_hsn()` resolves exact code → nearest rated ancestor → `gst_rate_reference` chapter default, and **reports which**, so the UI can say "inherited from the parent heading". NULL means unknown and must never render as 0% — 0% is a real rate. Rates stay informational; checkout still uses the flat `GST_RATE`.
- **Prefix joins must use the primary key.** `h2.code = left(h.code, length(h2.code))` cannot use an index and went quadratic over 22.6k rows (a five-minute statement). Both functions generate prefix *lengths* and join on equality instead; `_dbtools/apply-076.mjs` times every search path and fails over 3s.
- **Invalid codes on live listings.** `hsn_codes_not_in_master()` counts the codes (29) and `invalid_hsn_listings()` returns the 37 listings carrying them, because the form only ever checked "4–8 digits". Admin → HSN manager → **Fix these listings** (`InvalidHsnFixer`) repoints each one via `PUT /api/admin/hsn/listing`, which writes `hsn_code` alone so a fix cannot push a live listing back through review.
- **The fixer assists, it does not classify.** Only a *mechanical* fix is prefilled: the typed code shortened to a real **6-digit subheading** (62089100 → 620891 "OF COTTON"). A 4-digit ancestor was tried and rejected — it prefilled `8445` "machines for preparing textile fibres" for a test listing called "demoo". The most-used code in the same category is offered as a clickable hint and **never** prefilled: it is right for a coherent category (live plants all sit on `06029090`) and badly wrong for a grab-bag one, where it files a portable fan under "laser jet printer" and a lithium battery under "waste and scrap of precious metal". Picking an HSN code is a GST classification decision and stays with a human.

### The Flutter app: `/api/v1` + a server-driven storefront
The customer app is `../tweekart-flutter` (Flutter, Android). It replaced the native Kotlin app (`../tweekart-android`, frozen since 2026-09-24).
- **`/api/v1/*` is the app's API.** `next.config.mjs` rewrites it onto today's `/api/*` routes (`afterFiles`), so a real file under `app/api/v1/` wins. **Before changing an `/api` route's request or response shape, pin the old behaviour for installed apps** by adding its `app/api/v1/...` file first. The app authenticates with the Supabase access token as `Authorization: Bearer` (`getAuthUserIdFromRequest`).
- **Storefront screens are server-driven** (`features/sdui/`): the home tab is `GET /api/v1/home`, and any path the app has no native screen for is asked of `GET /api/v1/sdui?route=<website path>` (admin landing pages; unknown paths get an "open on the website" screen). Product, listing, search, cart, account are native Flutter screens reading JSON.
- **App routes are website paths** (`/products/{slug}`, `/category/{slug}`, `/account/orders/{id}`), so CMS hrefs, shares, pushes and Android App Links (`public/.well-known/assetlinks.json`, package `com.tweekart.customer`) all resolve to the same screen. `assetlinks.json` holds the **upload key** fingerprint only; add Play App Signing's fingerprint after the first Play upload or links will not verify for Play installs.
- `features/sdui/schema.ts` is a contract with builds already on phones: add node types and fields, never change existing meanings; the app skips unknown types. Screens are user-agnostic and CDN-cached — cart, wishlist and auth live in the app.
- **Remote app config** (`features/app-config.ts` → `GET /api/v1/app/config`): `min_supported_version_code` (blocking "Update required"), `latest_version_code` (dismissible prompt) and feature flags. Bump `latest_version_code` when a new build is live on Play.

### CMS-driven homepage & footer
`cms_sections` rows drive content by `surface` (`home`, `footer`). `getHomePage()` (`features/cms/queries.ts`) has **no fallback** — if the DB has no active `home` rows, the homepage renders empty. `getFooter()` **does** fall back to `components/Footer.defaults.ts` when no `footer` row exists. The homepage is ISR (`revalidate = 60`).

**"Show all products on the home page"** (migration 071, `features/cms/home-mode.ts`) is one switch on `/admin/cms`. On, the homepage keeps only the **`KEPT_KINDS`** — `hero`, `dual_banner` and `category_strip` — and renders one infinite-scroll grid of the whole live catalogue under them, **newest first** (`sort: "newest"` → `created_at desc`; the `"relevance"` alternative orders by rating, which on a whole-catalogue feed just reads as an arbitrary mix). The category tiles are in that set on purpose: with the rails hidden they are the only way off the home page into a category. The curated kinds (product rails, flash sale, brand spotlight, testimonials, service highlights) are **hidden, not deleted**, so switching it off restores the page as configured. The switch is a **config row** in `cms_sections` (`surface 'home'`, `kind 'home_mode'`, state in `payload.enabled`) — `active` must stay `true` because the anon storefront policy is `using (active)` (066). It is not a section: `getHomePage()` strips that kind, and the admin page keeps it out of `CmsSectionManager`.

`getHomePage()` does both the stripping and the banner filter **inside** its `unstable_cache` body, so `/api/cms/home` (the Android client) sees the same page — and, less obviously, the sections that won't render never cross the cache boundary. Returning the raw rows and filtering after put all 60-odd home rows (every hidden banner URL and rail config) into the page's flight payload.

The feed itself is `AllProductsSection` (server; first `ALL_PRODUCTS_PAGE_SIZE` = 50 products, cookieless so `/` stays `○`) wrapping `AllProductsFeed` (client; fetches `/api/products?page=N&pageSize=50` on an IntersectionObserver sentinel). `listProducts` clamps `pageSize` to `MAX_PAGE_SIZE` and orders by `id` as a **tiebreaker** — without it, equal sort keys let consecutive pages repeat or skip a product.

### Storefront must stay statically cached — never read cookies in the (store) render path
Reading cookies anywhere in a storefront server component (`cookies()`, `supabaseServer()`, `getAuthUserId()`) silently forces the **whole route tree dynamic** — no edge cache, every hit re-renders on a function (was ~2s TTFB; cached is ~0.25s). Keep it static/ISR:
- `app/(store)/layout.tsx` reads **no** auth. `CartProvider`/`WishlistProvider` take an **optional** `isAuth` prop — role-gated layouts pass `isAuth={true}`, the storefront omits it and the providers resolve auth client-side (`supabaseBrowser().auth.onAuthStateChange`).
- Storefront data uses the **cookieless** `supabasePublic()` client (anon; the storefront policies of migration 066 give it the live catalogue): `getHomeSections`/`getFooter` (cached) and `listProducts`. Anything outside the catalogue (e.g. a seller's pickup pincode) goes through the equally cookieless `supabaseAdmin()`. Verify with the build route table — storefront pages should be `○` (ISR), not `ƒ`. `/products` & `/category/[slug]` are legitimately `ƒ` (they read `searchParams`).

### B2C / B2B channel split
Products carry `b2c_available` / `b2b_available` flags (migration `009`). The storefront product query filters `.eq("b2c_available", true)` (`features/products/queries.ts`), and B2B-only products 404 on the customer surface. A product invisible on the storefront is usually `b2c_available = false`, not a bug.

### Storage & payments
- **R2** (S3-compatible, `lib/r2.ts`): two buckets — a **public** one (product images, CMS banners; served via `R2_PUBLIC_BASE_URL`, whitelisted in `next.config.mjs` image hosts) and a **private** one (B2B payment receipts; read only via short-lived presigned GET URLs).
- **Razorpay** (`lib/razorpay.ts`) for online B2C; COD; B2B settles by bank transfer + receipt verification.

## Database & migrations

- `lib/supabase/schema.sql` is the canonical schema; numbered migrations in `lib/supabase/migrations/` layer changes (and define the order/payout/tax RPCs).
- **Migrations are NOT auto-applied** (no `supabase/migrations` dir; the build/deploy never runs them). Apply them manually via the Supabase CLI (project linked to ref `kdsiijtirjjtolacmknw`) or via the per-file `_dbtools/*.mjs` runner scripts. `_dbtools/` is gitignored and needs `pg` installed plus a local `_dbtools/conn.json` (DB credentials — never commit it).
- When changing money/order/return behavior, update both the SQL migration **and** the matching TS constants (see "Money & orders" above).
- **New tables and functions start closed** (default privileges + the `rls_auto_enable` event trigger, migration 066). Don't `grant` anything to `anon`/`authenticated` and don't `disable row level security` — that is how migrations 040–042 once "fixed" empty results, and it left the whole database writable by anyone. A server query that returns nothing is a code problem: it must run through `supabaseServer()`/`supabaseAdmin()`. The only anon grant is the storefront catalogue; widen it only for genuinely public, read-only data, with a `to anon` select policy.
- `lib/supabase/rollbacks/066_lock_down_client_access.sql` reopens the database (emergency only). `_dbtools/apply-066.mjs` applies 066 with in-transaction checks; its dry run is the default.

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
