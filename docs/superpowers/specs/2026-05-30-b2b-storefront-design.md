# B2B portal → storefront design

**Date:** 2026-05-30
**Status:** Approved (design), pending implementation plan
**Goal:** Make the B2B portal shop-and-browse like the customer storefront instead of a dashboard panel — drop the left sidebar, make the catalog/cart full-width storefront surfaces, and move dashboard/orders/account into a customer-style account hub.

## Background

The B2B portal lives under `app/(b2b)/`. The parent `app/(b2b)/layout.tsx` already supplies the **same chrome as the customer storefront**: `TopNav`, `Footer`, and `CartProvider`. What makes it feel like a separate "portal" is:

- The nested `app/(b2b)/b2b/(portal)/layout.tsx`, which adds a **240px left `B2BSidebar`** (Dashboard · Catalog · Bulk cart · Orders · Account) and a `grid-cols-[240px_1fr]` content column.
- Dashboard/orders pages styled as a back-office.

The customer surface, by contrast, is `TopNav`-driven with no sidebar; the customer **account hub** (`app/account/layout.tsx`) is a `grid-cols-[240px_1fr]` with `AccountSidebar` (Overview · Orders · Addresses · Wishlist, navy active state).

Key constraints discovered:

- **`TopNav` is hardcoded to customer destinations** (`components/TopNav.tsx`): search → `/products`, Account → `/account`, Wishlist → `/wishlist`, cart → consumer `useCart()` drawer. On B2B pages these point to the wrong places.
- **The B2B bulk cart is separate state** — `app/(b2b)/b2b/(portal)/cart/page.tsx` reads `/api/b2b/cart` with the `B2BCart` type, **not** the customer `useCart()`/`CartProvider`. There is no `CartDrawer` rendered in the B2B layout. So a B2B cart icon must navigate to the `/b2b/cart` page.
- The B2B catalog (`/b2b/products`) already uses a filter-rail + grid (`B2BFilterRail` + `B2BCatalogGrid`), close in spirit to customer `/products`.

## Decisions (from brainstorming)

1. Scope = **"Drop sidebar, shop like storefront"** (not a restyle-in-place).
2. Navigation = **B2B-aware TopNav + account hub** (not a secondary B2B strip).
3. Cart icon = **links to `/b2b/cart`, no live count badge** for the first cut (count badge is a deferred fast-follow).

## Design

### 1. Two surfaces inside `(b2b)`, split by route group

Route groups do not change URLs, so all existing `/b2b/*` links stay valid.

- **Shop surface** (full-width, storefront feel): `/b2b/products`, `/b2b/cart`.
  - `app/(b2b)/b2b/(portal)/layout.tsx` is rewritten to drop `B2BSidebar` and the `grid-cols-[240px_1fr]`. It becomes a plain centered container:
    `max-w-[1280px] mx-auto px-4 md:px-6 py-6`.
- **Account hub** (mirrors `/account`): `/b2b/dashboard`, `/b2b/orders`, `/b2b/account`.
  - Add a nested group `app/(b2b)/b2b/(portal)/(hub)/layout.tsx` with `grid-cols-1 md:grid-cols-[240px_1fr]` + a new `B2BAccountSidebar`.
  - Move `dashboard/`, `orders/`, and `account/` page directories into `(hub)/`. URLs are unchanged (`/b2b/dashboard`, etc.).
  - `cart/` and `products/` stay directly under `(portal)/` (shop surface, no sidebar).

> **Invoice sub-route decision (resolved):** `orders/[id]/invoice/` is nested under `orders/`, so in Next.js it inherits whatever layout `orders/` lives under — it cannot have a different layout from the orders list while sharing the `/b2b/orders` path. Decision: `orders/` (list **and** invoice) moves into `(hub)`. On screen the invoice renders inside the hub content column (acceptable, in-context). The hub `B2BAccountSidebar` must carry `print:hidden` so it disappears when the invoice is printed via `PrintTrigger`. Plan must verify the printed invoice shows no sidebar/chrome.

### 2. `B2BAccountSidebar` (new component)

`features/b2b/components/B2BAccountSidebar.tsx`, modeled on `features/account/components/AccountSidebar.tsx`:

- Same shell classes: `w-full md:w-60 md:shrink-0 bg-white border border-ink-200 rounded-xl p-3 md:sticky md:top-24`.
- Same mobile pattern: horizontal-scroll row at `<md` (`flex gap-1 overflow-x-auto`), vertical at `md+`.
- Header label: `My account` (or `B2B account`).
- Items: Dashboard (`/b2b/dashboard`, exact) · Orders (`/b2b/orders`) · Profile (`/b2b/account`) · Addresses (`/account/addresses`).
- Active state: navy (`bg-navy-800 text-white`) to match the customer hub. (The old `B2BSidebar` used `b2b-50/b2b-500`; the hub adopts the account-hub navy for consistency with the customer pattern.)

The old `features/b2b/components/B2BSidebar.tsx` is removed (no other consumers — verify in plan).

### 3. B2B-aware `TopNav`

Add an optional prop to `components/TopNav.tsx`:

```ts
export function TopNav({ variant = "store" }: { variant?: "store" | "b2b" } = {}) { … }
```

- `app/(b2b)/layout.tsx` renders `<TopNav variant="b2b" />`. All other layouts (`(store)`, `account`) keep the default `variant="store"` — **no behavioral change to the customer surface.**
- In `variant === "b2b"`:
  - Search `form action` → `/b2b/products` (instead of `/products`).
  - Render a small `B2B` chip next to the logo (e.g. `bg-b2b-500 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded`), matching the chip used in the old sidebar header.
  - Account link → `/b2b/dashboard` (hub entry).
  - Wishlist link hidden.
  - Cart control becomes a `Link href="/b2b/cart"` (an `<a>`, not the `openDrawer()` button), with the same `ShoppingCart` icon. **No count badge** in this cut (the count lives in `/api/b2b/cart`, not `useCart()`).
- `variant === "store"` keeps current behavior exactly, including the `useCart()` drawer button and badge.

Implementation note: `useCart()` is only needed in store mode. Guard its use so the b2b branch does not depend on consumer cart state (e.g. read it unconditionally but only render the badge/drawer button in store mode — `CartProvider` IS present in the b2b layout, so calling `useCart()` is safe; we simply don't surface it).

### 4. Page bodies

No redesign required. Pages already use storefront tokens (white `rounded-xl` cards). After the layout change they render full-width (shop) or inside the hub grid (account hub). Verify nothing assumed the old 240px column width.

## Affected files

**Modified**
- `components/TopNav.tsx` — add `variant` prop + b2b branch.
- `app/(b2b)/layout.tsx` — pass `variant="b2b"`.
- `app/(b2b)/b2b/(portal)/layout.tsx` — remove sidebar, full-width container.

**Added**
- `features/b2b/components/B2BAccountSidebar.tsx`.
- `app/(b2b)/b2b/(portal)/(hub)/layout.tsx` — account-hub grid + `B2BAccountSidebar`.

**Moved (URLs unchanged)**
- `app/(b2b)/b2b/(portal)/dashboard/` → `…/(portal)/(hub)/dashboard/`
- `app/(b2b)/b2b/(portal)/orders/` → `…/(portal)/(hub)/orders/`
- `app/(b2b)/b2b/(portal)/account/` → `…/(portal)/(hub)/account/`

**Removed**
- `features/b2b/components/B2BSidebar.tsx` (after confirming no other imports).

## Edge cases

- **B2B cart count badge** — deferred. Cart icon links to `/b2b/cart` without a number. If wanted later: add a tiny B2B-cart-count source (context or a small fetch) and surface it in the b2b TopNav branch.
- **Mobile** — `B2BAccountSidebar` reuses the horizontal-scroll-row pattern at `<md`, consistent with the just-shipped responsive pass. Shop pages are already responsive.
- **Checkout** — `/b2b/checkout` is outside `(portal)`; unchanged.
- **Invoice print page** — lives in `(hub)` under `orders/`; add `print:hidden` to `B2BAccountSidebar` so the printed invoice shows no chrome. Verify `/b2b/orders/[id]/invoice` prints cleanly.

## Out of scope

- B2B bulk-cart count badge (deferred).
- Any change to the consumer storefront, wishlist, or `account` area.
- Pricing/tier/MOQ logic and the catalog data layer.

## Success criteria

- No `B2BSidebar` rail anywhere in the B2B portal; catalog and bulk cart render full-width like the storefront.
- `/b2b/dashboard`, `/b2b/orders`, `/b2b/account` render with a customer-style account-hub sidebar; URLs unchanged.
- On B2B pages the TopNav search → `/b2b/products`, Account → `/b2b/dashboard`, cart → `/b2b/cart`, Wishlist hidden, `B2B` chip shown.
- Customer storefront `TopNav` and all `/account` pages behave exactly as before.
- `npm run build` (lint + typecheck) passes; mobile audit shows no overflow on `/b2b/products`, `/b2b/dashboard`, `/b2b/orders`.
