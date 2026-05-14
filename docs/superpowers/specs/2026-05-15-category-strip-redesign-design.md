# Category strip redesign — design

**Date:** 2026-05-15
**Status:** Approved
**Topic:** Replace icon-based category tiles with arched-frame photo tiles

## Problem

The home page category strip (`CategoryCards.tsx`, fed by the CMS `category_strip`
payload) renders each category as a 48px Lucide icon in an orange rounded square.
The desired direction is a photo-based tile: a clean product shot in an arched
frame, matching a reference screenshot the user provided.

Tweekart has three categories: **Laptops**, **Phones**, **Audio** (refurbished
electronics marketplace).

## Goals

- Category tiles show a clean product photo instead of an icon.
- Arched frame style (arch-top, rounded-bottom) on a soft orange tint.
- No broken tiles before images are uploaded — graceful icon fallback.
- Minimal data change: CMS-payload only, no schema migration.

## Non-goals

- Adding an `image_url` column to the `categories` table.
- Changing category pages, filter rails, or anywhere else categories appear.
- Sourcing/producing the actual product photos (user uploads to R2, same flow
  as product photos).

## Design

### 1. Component — `features/cms/components/CategoryCards.tsx`

Replace the icon box with an arched-frame photo tile. `CategoryCards` stays a
server component; it renders a new client sub-component for the image (the
fallback needs `onError`, which is client-only).

- **Frame:** `aspect-square`, `rounded-t-[100px] rounded-b-lg`, `overflow-hidden`,
  `bg-orange-50`.
- **Photo:** fills the frame, `object-cover`, rendered via `next/image`.
- **Label:** unchanged — `text-[13px] font-semibold` below the frame.
- **Hover:** existing lift / shadow / border-color transition stays.
- **Layout:** **unchanged.** The existing `md:grid md:grid-cols-8` renders the 3
  cards left-aligned at ~140px each — the right scale for the arched photo tiles.
  (`grid-cols-3` would stretch each tile to ~400px.) Mobile keeps the horizontal
  snap-scroll (`overflow-x-auto`, fixed `w-[120px]` tiles).

### 1b. New component — `features/cms/components/CategoryTileImage.tsx`

A small `"use client"` component, modeled on the existing
`features/products/components/ProductImage.tsx` pattern (`next/image` +
`useState` + `onError`). Difference: the category fallback is **not** the generic
`ImageOff` placeholder — it renders the category's own Lucide `icon` centered in
the `bg-orange-50` arched frame. Props: `src` (`image_url`), `icon` (Lucide name),
`alt`. `CategoryCards` can't reuse `ProductImage` directly because the fallback
differs.

### 2. Data model

- **`features/cms/types.ts`** — `CategoryCardsPayload` gains an optional field:
  ```ts
  export type CategoryCardsPayload = {
    cards: Array<{ slug: string; name: string; icon: string; image_url?: string; href: string }>;
  };
  ```
  `icon` remains required (it is the fallback).
- **`_dbtools/seed.mjs`** — the 3 cards in the `category_strip` payload get an
  `image_url` pointing at the R2 public bucket:
  ```js
  cards: [
    { slug: "laptops", name: "Laptops", icon: "Laptop",      image_url: "<R2>/seed/category-laptops.jpg", href: "/products?category=laptops" },
    { slug: "phones",  name: "Phones",  icon: "Smartphone",  image_url: "<R2>/seed/category-phones.jpg",  href: "/products?category=phones"  },
    { slug: "audio",   name: "Audio",   icon: "Headphones",  image_url: "<R2>/seed/category-audio.jpg",   href: "/products?category=audio"   },
  ]
  ```
  `<R2>` = the existing `pub-…r2.dev` public base URL already used for product
  seed images.
- **`categories` table** — unchanged.

### 3. Images & fallback

- **Images:** 3 files uploaded to R2 `tweekart-public` bucket, `seed/` folder,
  flat-white background per the design system's product-photography rule:
  - `seed/category-laptops.jpg`
  - `seed/category-phones.jpg`
  - `seed/category-audio.jpg`
- **Fallback:** when `image_url` is absent (or not yet uploaded), render the same
  arched frame with `bg-orange-50` and the existing Lucide `icon` centered inside
  it. The tile keeps its shape and never renders broken — the strip works before
  and after the images land.

## Files touched

| File | Change |
|------|--------|
| `features/cms/components/CategoryCards.tsx` | Arched photo tile; renders `CategoryTileImage` (layout/grid unchanged) |
| `features/cms/components/CategoryTileImage.tsx` | **New** — client `next/image` wrapper, falls back to Lucide icon |
| `features/cms/types.ts` | `image_url?: string` added to `CategoryCardsPayload` cards |
| `_dbtools/seed.mjs` | `image_url` added to the 3 `category_strip` cards |

No schema migration. No changes to `schema.sql`.

> **Note:** `_dbtools/` is gitignored ("local DB migration tooling — never
> commit"). The `seed.mjs` edit must still be made locally so re-seeding picks
> up the `image_url` values, but it will not appear in commits.

## User action required

Upload 3 flat-white product photos to R2 `tweekart-public/seed/` with the exact
names above. Until then, tiles render the icon fallback.
