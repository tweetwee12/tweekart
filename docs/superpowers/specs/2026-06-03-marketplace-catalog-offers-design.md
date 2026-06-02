# Marketplace: Catalog Products + Seller Offers — Design Spec

> Status: approved in brainstorming 2026-06-03. Supersedes the catalog-template prefill feature
> (`2026-06-01-catalog-template-listings-design.md`), which is a prefill helper, not a shared catalog.

## Goal

Turn Tweekart from a **one-row-per-listing** store into a **product-centric marketplace**:
a single canonical catalog of products (each with one HSN), with multiple sellers attaching
**offers** (their own price/stock/terms) to the same product. Customers browse and buy
**products** — never sellers. When a product has several sellers, the system silently sells the
**lowest in-stock offer**; there is no buy-box UI and the customer never chooses a seller.

## Model decisions (locked during brainstorming)

1. **Offer→product link:** pick-only / explicit attach. A seller attaches an offer to an existing
   catalog product, or *proposes* a new product (which becomes a catalog product on admin approval).
   No free-form duplicate listings, no fuzzy matching.
2. **Existing data:** greenfield reset — current `products` and dependent test rows are wiped; the
   real catalog is loaded fresh by admin.
3. **Multiple sellers, different rates:** allowed; the same product (same HSN) shows all sellers'
   supply, differing only by price.
4. **Purchase rule:** **auto lowest in-stock offer.** Customer picks the product; the system uses
   the lowest in-stock approved/visible offer for price + fulfillment, resolved at checkout. No
   buy-box widget, no seller-picker.
5. **Condition:** fixed on the catalog product — `iPhone 15 (New)` and `iPhone 15 (Refurbished)`
   are **separate catalog products** (same HSN, distinct rows).
6. **HSN:** one per product. Lives on the catalog product; shared by every seller; sellers cannot
   change it.
7. **Approval:** every offer is `pending` until admin approves. Seller-proposed products are also
   `pending` until admin approves (which mints the catalog product and activates the proposer's offer).
8. **Data model shape:** clean split — new `catalog_products` + `offers` tables; the old `products`
   table is dropped. Cart/orders/wishlist/reviews repoint to the new model.

## Architecture

### Tables

**`catalog_products`** — canonical, admin-owned. One row per product *per condition*.

| column | notes |
|---|---|
| `id` uuid pk | |
| `slug` text unique not null | |
| `name` text not null | |
| `description` text | |
| `condition` text not null | `new` \| `refurbished`, fixed on the row |
| `images` text[] | |
| `specs` jsonb not null default '{}' | |
| `processor` text | carried from current products (filter facet) |
| `brand_id` uuid → brands(id) | |
| `category_id` uuid → categories(id) | |
| `hsn_code` text | **one HSN per product**; sellers cannot override |
| `rating_avg` numeric, `rating_count` int, `review_count` int | aggregated from reviews of this catalog product |
| `approval_status` text not null default 'approved' | `pending`\|`approved`\|`rejected` — admin-created rows are `approved`; seller-proposed start `pending` |
| `rejection_reason` text | |
| `active` boolean not null default true | admin can retire a product without deleting it |
| `proposed_by_seller_id` uuid | nullable; who proposed it, null for admin-created |
| `created_at` timestamptz not null default now() | |

**`offers`** — seller-owned. One seller's terms for one catalog product.

| column | notes |
|---|---|
| `id` uuid pk | |
| `catalog_product_id` uuid not null → catalog_products(id) | |
| `seller_id` uuid not null | |
| `price` int not null, `mrp` int not null | GST-inclusive (see Pricing) |
| `stock` int not null default 0 | |
| `sku` text | seller-specific |
| `cod_available` boolean, `free_delivery` boolean, `delivery_eta_days` int | |
| `b2c_available` boolean, `b2b_available` boolean, `b2b_moq` int | channel + MOQ live on the offer |
| `approval_status` text not null default 'pending' | `pending`\|`approved`\|`rejected` |
| `rejection_reason` text, `visible` boolean not null default true | |
| `submitted_at` timestamptz, `created_at` timestamptz not null default now() | |
| **unique `(catalog_product_id, seller_id)`** | one offer per seller per catalog product |

Indexes: `offers(catalog_product_id, approval_status, visible)`, `offers(seller_id, approval_status)`,
`catalog_products(approval_status, active)`, plus category/brand FKs.

### Derived: effective price / live offer

A catalog product is **storefront-visible** for a channel when it is `approved` + `active` AND has
≥1 offer that is `approved` + `visible` + `stock > 0` for that channel. The **effective offer** is
the lowest-`price` such offer (ties broken by `created_at` asc — stable). Backed by a SQL view or
RPC (e.g. `catalog_effective_offer`) so the price math stays server-side, consistent with how the
repo already pushes order/price math into Postgres. Used for card price, product-page price, and
sorting.

## Data flow

### Storefront (customer)
- **Listing pages** (`/products`, category/brand, search, CMS rows) query `catalog_products`
  (approved + active) joined to the effective B2C offer. Card shows product name/image, condition
  (`NEW`/refurbished chip), and the **effective (lowest in-stock) price** + MRP/discount from that
  offer. No seller name. Price sorts use the effective price.
- **Product page** (`/products/[slug]`) resolves a `catalog_product` (404 if not approved/active or
  no live offer). Shows product info, the effective price, reviews, and a single **Add to cart**
  (no seller-picker). Optional non-interactive note: "Available from N sellers." The customer never
  selects a seller.

### Cart & orders
- `cart_items` reference **`catalog_product_id`** + qty (you cart a *product*). Cart display price =
  current effective offer.
- `place_order` / `place_b2b_order` (rewritten): for each line, **resolve and lock the lowest
  in-stock approved/visible offer** for that catalog product + channel (`FOR UPDATE`), decrement
  **that offer's** `stock`, attribute the line to `offers.seller_id` for payouts, and snapshot
  `{catalog_product name/image, seller, price}` into `order_items`. If no in-stock offer exists at
  checkout, the line fails as out-of-stock. Multi-seller carts split payouts per line exactly as
  today.
- `order_items` store `offer_id` (resolved at purchase) + the snapshot, so retiring an offer or
  catalog product never corrupts order history.
- **Wishlist** moves to `catalog_product_id`.
- **Reviews** attach to `catalog_product_id`; seller reputation stays on `sellers` separately.

### Pricing / GST (unchanged math)
Prices stay **GST-inclusive** — displayed price is what the customer pays; GST is *extracted* for
invoicing, never added. `lib/pricing.ts` constants and the GST-inclusive totals from
`006_tax_inclusive.sql` carry over verbatim; the rewritten RPCs read the per-line price from the
resolved **offer** instead of a product. Verify with a rolled-back dry-run (per the order-RPC rule).

### Seller flows
- **Add a listing** (the existing chooser, repurposed):
  - *Sell from catalog* → search/pick a catalog product → enter only offer terms (price, MRP, stock,
    SKU, COD, delivery ETA, channel, B2B MOQ) → offer created `pending` → admin approves → live.
  - *Propose a new product* → seller supplies descriptive fields (name, description, category,
    condition, images, specs, HSN) **plus** their offer terms → creates a `pending` catalog product
    (`proposed_by_seller_id`) **and** a `pending` offer → admin reviews once → on approval the
    catalog product goes `approved`+`active` and the offer goes live.
- **"My offers"** lists the seller's offers (per catalog product) with status + rejection reason.
  Sellers never edit catalog descriptive data (admin owns it).
- **Editing an offer:** changing price/terms re-submits the offer to `pending` for admin re-approval.
  While `pending`, the offer is excluded from the storefront/effective-offer set (it goes dark until
  re-approved — the previous price does **not** keep selling). Plain stock/restock updates stay live
  so inventory isn't blocked.

### Admin flows
- **Catalog management:** create/edit/retire `catalog_products` (incl. HSN, condition, brand,
  category, images, specs). Admin-created products are `approved`+`active` immediately and instantly
  listable.
- **Review queues:** (1) **product proposals** — pending seller-proposed catalog products
  (approve → mint product + activate proposer's offer, or reject with reason); (2) **offer
  approvals** — every new offer and every price/terms edit, pending until approved.
- **HSN integrity:** HSN set once on the catalog product; approving offers never touches it.
- Audit-logged with new actions: `catalog_product_create/approve/reject`, `offer_approve/reject`.

## Greenfield reset (one-time migration)
Run via the `_dbtools` runner against the prod DB; **snapshot affected tables first** and require an
explicit confirm before executing (destructive).
- **Dropped:** `products`.
- **Truncated (test data, FK to products):** `order_items`, `orders`, `cart_items`, `wishlist`,
  `reviews`, product-referencing payout/commission rows.
- **Kept:** `user_profiles`/auth, `sellers`, `categories`, `brands`, `cms_sections`.
After reset: admin loads the real catalog; sellers attach offers.

## Build sequence (one coherent change, sequenced; storefront/cart/orders is the cutover)
1. **Data + money core:** new tables, reset migration, `catalog_products`/`offers` models, rewritten
   `place_order`/`place_b2b_order` on offers, the effective-offer view/RPC. Dry-run verified.
2. **Admin:** catalog CRUD, product-proposal queue, offer-approval queue, audit actions.
3. **Seller:** sell-from-catalog offer create, propose-new-product, "My offers" management.
4. **Customer cutover:** product-centric listing + effective price, product page (no seller-picker),
   cart/checkout/wishlist/reviews on the new model.

## Testing
- Per-task gates: `npm run typecheck`, `npm run lint`, `npm run build`.
- Order RPCs: rolled-back dry-run verifying GST-inclusive totals + correct lowest-offer resolution,
  stock decrement on the resolved offer, and per-seller payout split.
- Playwright e2e (run under `--project=chromium-mobile`): product-centric listing renders; product
  page sells the lowest in-stock offer; seller offer-create goes pending; admin approves; out-of-stock
  lowest offer falls through to the next; proposal flow mints a catalog product.

## Out of scope (YAGNI)
- Buy-box UI / customer seller-selection.
- Fuzzy/auto product matching of seller uploads.
- Round-robin / order-sharing across sellers.
- Backfill/migration of existing listings (greenfield reset instead).
- Seller-set customer pricing controls beyond a plain price per offer.
