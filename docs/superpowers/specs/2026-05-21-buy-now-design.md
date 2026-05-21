# Direct "Buy Now" — single-product checkout

**Date:** 2026-05-21
**Status:** Approved

## Problem

Today the "Buy now" button on a product page calls `add(productId, qty)` — it merges
the item into the user's existing cart and routes to `/checkout`, which then shows the
**entire** cart. A customer who already has items in their cart cannot buy a single
product directly; Buy Now is indistinguishable from "add to cart then check out".

Desired behaviour: clicking **Buy now** purchases **only that one product**, leaving the
existing cart completely untouched.

## Constraint

The whole order flow is cart-coupled:
- `revalidateForCheckout()` reads the entire user cart.
- The `place_order` Postgres RPC locks every product in the cart, decrements stock,
  records redemptions, and **clears the cart** in one transaction.
- `app/checkout/page.tsx` reads `/api/cart` for line display.

So Buy Now needs a path that bypasses the cart entirely. A "stash the cart, replace with
one item, restore later" approach was rejected — it leaves the cart in a wrong state on
payment-window crash, browser close, tab navigation, or concurrent tabs.

## Design

Mode is carried in the URL: `/checkout?buy_now=<productId>&qty=<n>`. The existing cart
and cart-checkout flow are unchanged; Buy Now is a sibling path.

### 1. New RPC `place_buy_now_order` (migration `014_buy_now.sql`)

A sibling of `place_order`. Takes `p_product_id` + `p_qty` instead of reading
`cart_items`:
- Locks the single product row `FOR UPDATE`.
- Re-validates approval/visibility/stock/COD (mirrors `place_order`).
- Runs the **identical** coupon validation, totals, and COD-cap logic.
- Inserts the order + one `order_item`, decrements stock, records the coupon redemption.
- **Never reads or clears `cart_items` / `carts`.**
- Same return shape and same `expires_at` → existing `cancel_expired_orders` cron
  restocks abandoned buy-now orders automatically.
- Clamps `p_qty` to `[1, stock]` server-side (trust boundary).

### 2. `features/checkout/server.ts`

- `revalidateForCheckout(buyNow?: { productId, qty, couponCode? })` — when `buyNow` is
  given, validate that single product (reuse `fetchProducts`) and compute totals with the
  passed coupon. Returns the same `CheckoutRevalidation` shape **plus**:
  - `items: OrderItem[]` (the single line, for summary display), and
  - `coupon?: { ok: true; applied } | { ok: false; reason; message }` so the page can show
    applied/failed coupon feedback without a separate endpoint.
  No args → behaves exactly as today (cart mode).
- `createBuyNowOrder(productId, qty, addressId, paymentMethod, couponCode?)` — calls the
  new RPC; returns `{ ok, order }` like `createOrderFromCart`.

### 3. API routes (extend, don't duplicate)

- `POST /api/checkout/revalidate` — accepts optional body `{ buy_now: { product_id, qty },
  coupon_code }`; passes through to `revalidateForCheckout`.
- `POST /api/orders` — accepts optional `{ buy_now: { product_id, qty }, coupon_code }`;
  routes to `createBuyNowOrder` when present, else `createOrderFromCart`.

### 4. `app/checkout/page.tsx`

Reads `buy_now`/`qty` from `useSearchParams`. In buy-now mode:
- Skips the `/api/cart` fetch; builds the summary line from the revalidate response's
  `items`.
- Passes the buy-now payload + held coupon code to revalidate and to `/api/orders`.
- Shows a coupon input that re-calls revalidate with the entered code (code held in React
  state, not the URL). Reuses existing coupon error copy.
- Address + Razorpay/COD steps and the confirmation redirect are identical.
- Cart stays untouched throughout.

### 5. `features/products/components/AddToCartActions.tsx`

The Buy-now branch stops calling `add()`:
- Logged in → `router.push('/checkout?buy_now=<id>&qty=<n>')`.
- Guest (`!isAuth` from `useCart()`) → `router.push('/login?next=' + encodeURIComponent(...))`
  so they land back on the buy-now checkout after signing in.
"Add to cart" is unchanged.

### Types (`features/orders/types.ts`)

Extend `CheckoutRevalidation` with optional `items?: OrderItem[]` and
`coupon?: { ok: true; applied: AppliedCoupon } | { ok: false; reason: CouponError; message: string }`.

## Deploy

Migration `014_buy_now.sql` is **not auto-applied** (per CLAUDE.md). It must be run
manually via the Supabase CLI / `_dbtools` runner against ref `kdsiijtirjjtolacmknw`
before the feature works in prod.

## Testing

- `npm run build` (lint + typecheck gate).
- Playwright buy-now happy-path: from a product page, Buy now → checkout shows only that
  product → place COD order → confirmation; verify the pre-existing cart is unchanged.
