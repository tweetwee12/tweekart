# Category Photo-Tile Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the home page's icon-based category tiles with arched-frame product photos, with a graceful Lucide-icon fallback.

**Architecture:** `CategoryCards` stays a server component. A new `"use client"` sub-component, `CategoryTileImage`, renders the photo via `next/image` and falls back to the category's Lucide icon on missing/404 images (modeled on the existing `ProductImage.tsx`). The CMS `category_strip` payload gains an optional `image_url` field; seed data points it at the existing R2 public bucket.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, `lucide-react`, `next/image`.

**Note on testing:** This project has no unit-test framework (no jest/vitest). Verification uses the project's actual checks — `npm run typecheck`, `npm run lint`, `npm run build` — plus a visual check in `npm run dev`. Do not add a test framework; that is out of scope.

**Branch:** Work is on `feat/category-photo-tiles` (already created, spec already committed there).

---

## File Structure

| File | Responsibility |
|------|----------------|
| `features/cms/types.ts` | Type definitions for CMS payloads. Add `image_url?` to category cards. |
| `features/cms/components/CategoryTileImage.tsx` | **New.** Client component: arched-frame `next/image` with icon fallback. One job — render one tile's image. |
| `features/cms/components/CategoryCards.tsx` | Server component: lays out the category strip. Delegates image rendering to `CategoryTileImage`. |
| `_dbtools/seed.mjs` | Local seed script (gitignored). Add `image_url` to the 3 `category_strip` cards. |

---

## Task 1: Add `image_url` to the CMS category payload type

**Files:**
- Modify: `features/cms/types.ts:15-17`

- [ ] **Step 1: Add the optional field to `CategoryCardsPayload`**

Replace lines 15-17:

```ts
export type CategoryCardsPayload = {
  cards: Array<{ slug: string; name: string; icon: string; href: string }>;
};
```

with:

```ts
export type CategoryCardsPayload = {
  cards: Array<{
    slug: string;
    name: string;
    icon: string;
    image_url?: string;
    href: string;
  }>;
};
```

- [ ] **Step 2: Verify types still compile**

Run: `npm run typecheck`
Expected: PASS, no errors. (`image_url` is optional, so no existing call site breaks.)

- [ ] **Step 3: Commit**

```bash
git add features/cms/types.ts
git commit -m "Add optional image_url to CategoryCardsPayload"
```

---

## Task 2: Create the `CategoryTileImage` client component

**Files:**
- Create: `features/cms/components/CategoryTileImage.tsx`
- Reference (read first, do not modify): `features/products/components/ProductImage.tsx`

- [ ] **Step 1: Read the reference component**

Read `features/products/components/ProductImage.tsx`. Note the pattern: `"use client"`, `useState` for a `failed` flag, `next/image` with `onError={() => setFailed(true)}`, and an early-return fallback when `!src || failed`. This new component mirrors that pattern but with a different frame and fallback.

- [ ] **Step 2: Create the component file**

Create `features/cms/components/CategoryTileImage.tsx` with exactly:

```tsx
"use client";
import { useState } from "react";
import Image from "next/image";
import * as Icons from "lucide-react";

type LucideIcon = React.ComponentType<{
  size?: number;
  strokeWidth?: number;
  className?: string;
}>;

// Arched-frame image for a category tile. Mirrors ProductImage's
// next/image + onError pattern, but the fallback is the category's own
// Lucide icon centered in the orange-tinted frame — so the tile keeps
// its shape if the image is missing or 404s (e.g. an R2 seed asset not
// yet uploaded).
export function CategoryTileImage({
  src,
  icon,
  alt,
}: {
  src: string | null | undefined;
  icon: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  const Icon =
    ((Icons as unknown) as Record<string, LucideIcon>)[icon] ?? Icons.Package;

  const frame =
    "w-full aspect-square rounded-t-[100px] rounded-b-lg overflow-hidden bg-orange-50";

  if (!src || failed) {
    return (
      <div
        className={`${frame} flex items-center justify-center text-orange-600`}
        aria-label={alt}
        role="img"
      >
        <Icon size={32} strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <div className={frame}>
      <Image
        src={src}
        alt={alt}
        width={240}
        height={240}
        className="w-full h-full object-cover"
        onError={() => setFailed(true)}
      />
    </div>
  );
}
```

- [ ] **Step 3: Verify it compiles and lints**

Run: `npm run typecheck && npm run lint`
Expected: PASS. No type errors, no lint errors. (The component is not yet imported anywhere — that is fine; it will be wired up in Task 3.)

- [ ] **Step 4: Commit**

```bash
git add features/cms/components/CategoryTileImage.tsx
git commit -m "Add CategoryTileImage: arched photo tile with icon fallback"
```

---

## Task 3: Rewire `CategoryCards` to use the photo tile

**Files:**
- Modify: `features/cms/components/CategoryCards.tsx` (full file replace)

- [ ] **Step 1: Replace the component file**

Replace the entire contents of `features/cms/components/CategoryCards.tsx` with:

```tsx
import Link from "next/link";
import type { CategoryCardsPayload } from "../types";
import { CategoryTileImage } from "./CategoryTileImage";

export function CategoryCards({ p }: { p: CategoryCardsPayload }) {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-8">
      <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory md:grid md:grid-cols-8 md:overflow-visible">
        {p.cards.map(c => (
          <Link
            key={c.slug}
            href={c.href}
            className="snap-start shrink-0 w-[120px] md:w-auto flex flex-col items-center gap-2.5 py-5 px-2 bg-white border border-ink-100 rounded-lg hover:-translate-y-0.5 hover:shadow-md hover:border-orange-200 transition-all duration-[180ms]"
          >
            <CategoryTileImage src={c.image_url} icon={c.icon} alt={c.name} />
            <span className="text-[13px] font-semibold text-center">{c.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
```

What changed vs. the original: the inline `Icon` resolution and the `<div className="w-12 h-12 ...">` icon box are gone — replaced by `<CategoryTileImage>`. The `<section>`, the `flex ... md:grid md:grid-cols-8 ...` layout, the `<Link>` classes, and the `<span>` label are **unchanged**.

- [ ] **Step 2: Verify it compiles, lints, and builds**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: All PASS. The build compiles the home page that renders `CategoryCards`.

- [ ] **Step 3: Visual check in the dev server**

Run: `npm run dev`, open the home page in a browser.
Expected: The category strip shows three tiles — Laptops, Phones, Audio — each an arched-top / rounded-bottom frame with a soft orange (`bg-orange-50`) background and the Lucide icon centered inside (the fallback, because no `image_url` is seeded yet). Tiles are ~140px wide on desktop, left-aligned; the strip scrolls horizontally on mobile. Hover still lifts the tile with a shadow.
Stop the dev server when done.

- [ ] **Step 4: Commit**

```bash
git add features/cms/components/CategoryCards.tsx
git commit -m "Render category strip with arched photo tiles"
```

---

## Task 4: Point seed data at the R2 category images

**Files:**
- Modify: `_dbtools/seed.mjs:254-258`

> `_dbtools/` is gitignored ("local DB migration tooling — never commit"). Make this edit so a re-seed populates `image_url`, but expect **no commit** for this file — `git add` will refuse it, and that is correct.

- [ ] **Step 1: Add `image_url` to the three category cards**

In `_dbtools/seed.mjs`, replace lines 254-258:

```js
      cards: [
        { slug: "laptops", name: "Laptops", icon: "Laptop", href: "/products?category=laptops" },
        { slug: "phones", name: "Phones", icon: "Smartphone", href: "/products?category=phones" },
        { slug: "audio", name: "Audio", icon: "Headphones", href: "/products?category=audio" }
      ]
```

with:

```js
      cards: [
        { slug: "laptops", name: "Laptops", icon: "Laptop", image_url: "https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev/seed/category-laptops.jpg", href: "/products?category=laptops" },
        { slug: "phones", name: "Phones", icon: "Smartphone", image_url: "https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev/seed/category-phones.jpg", href: "/products?category=phones" },
        { slug: "audio", name: "Audio", icon: "Headphones", image_url: "https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev/seed/category-audio.jpg", href: "/products?category=audio" }
      ]
```

The R2 base URL (`https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev`) is the same one already used by product `images` and the hero `media_url` in this file.

- [ ] **Step 2: Confirm the file is gitignored (expected)**

Run: `git check-ignore _dbtools/seed.mjs`
Expected: prints `_dbtools/seed.mjs` — confirming the change stays local and is intentionally not committed.

- [ ] **Step 3: (Optional, requires DB credentials) Re-seed**

If `_dbtools/` has a working `.env` with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, run the seed script the same way it is normally run for this project (e.g. `node _dbtools/seed.mjs`). If credentials are not available in this environment, skip — the code change in Tasks 1-3 is complete and correct on its own; the strip renders the icon fallback until the DB is re-seeded.

---

## Post-implementation: user action

Upload three flat-white-background product photos to the R2 `tweekart-public` bucket, `seed/` folder, named exactly:

- `seed/category-laptops.jpg`
- `seed/category-phones.jpg`
- `seed/category-audio.jpg`

Once uploaded **and** the DB is re-seeded (Task 4, Step 3), the tiles swap from the icon fallback to the photos automatically — no code change needed.

---

## Self-Review

- **Spec coverage:**
  - Arched-frame photo tile → Task 2 (frame classes) + Task 3 (wired in). ✓
  - `CategoryTileImage` client component modeled on `ProductImage` → Task 2. ✓
  - Icon fallback on missing/404 → Task 2 (`!src || failed` branch). ✓
  - `image_url?` on `CategoryCardsPayload` → Task 1. ✓
  - Seed data `image_url` → Task 4. ✓
  - Layout unchanged (`md:grid-cols-8`) → Task 3, Step 1 note. ✓
  - No schema migration → no task touches `schema.sql`. ✓
  - `_dbtools/` gitignored caveat → Task 4 callout. ✓
- **Placeholder scan:** No TBD/TODO; all code blocks are complete; the only "optional" step (Task 4 Step 3) is optional for a concrete, stated reason (credentials may be absent), not vagueness.
- **Type consistency:** `CategoryTileImage` props (`src`, `icon`, `alt`) in Task 2 match the call site in Task 3 (`src={c.image_url}` `icon={c.icon}` `alt={c.name}`). `image_url?: string` from Task 1 is `string | undefined`, accepted by the `src: string | null | undefined` prop. ✓
