# Footer CMS — Admin-editable Site Footer

**Date:** 2026-05-17
**Surface:** `/admin/footer` (new page) + global `components/Footer.tsx` (rewritten)
**Goal:** Let admins edit every textual and link element of the site footer — tagline, link columns, social icons, payment-method icons, app-store badges, and the legal row — from a dedicated admin page, with the rendered footer reading from the database on every request.

---

## 1. Background

`components/Footer.tsx` is currently hardcoded:
- 5 link columns whose `<a>` tags have no `href` (every link is dead).
- A fixed tagline, copyright, GST text, and dummy Privacy/Terms links.

The footer is included in `(store)`, `(b2b)`, `(seller)`, `(agent)`, `(admin)`, and `account` layouts via `import { Footer } from "@/components/Footer"`. Any update requires a code change and deploy.

We already have a CMS infrastructure: `cms_sections` table, `requireAdmin()`, `writeAuditLog()`, and an established ISR + `revalidatePath` pattern. This spec piggybacks on that infrastructure rather than introducing a new system.

---

## 2. Scope

**In scope**
- Editable: tagline, link columns (any count, each with heading + ordered links), social icons, payment-method icons, app-store badges, legal row (copyright, privacy URL, terms URL, GST text).
- Dedicated `/admin/footer` page (does NOT depend on the home-CMS section CRUD spec landing first).
- Server-side validation via zod.
- Idempotent seed migration that backfills the current footer content.
- Audit logging.
- Cache invalidation on save.

**Out of scope**
- Newsletter signup (deferred — needs subscriber storage and email service decisions).
- Live preview pane.
- Drafts / scheduled publishing — saves go live immediately.
- Per-locale variants.
- Drag-and-drop reordering — up/down buttons only.
- Image upload from this page — image fields use the existing Banner library or pasted URLs (the `ImageInput` component shared with the home-CMS spec).

---

## 3. Data model

Reuses `cms_sections` with a new `surface` value and a new `kind`. **No schema migration required** — only a data seed.

| Column | Value |
|---|---|
| `surface` | `'footer'` |
| `kind` | `'footer'` |
| `position` | `0` (singleton — only one footer row) |
| `active` | `true` |
| `payload` | the entire `FooterPayload` JSON (defined below) |

Rationale for cms_sections reuse: existing RLS, audit, indexes, and the established admin gateway pattern. The "section" concept here is degenerate (always one row), but the cost of a dedicated table is not justified.

---

## 4. Payload type (`features/cms/types.ts`)

Added to the same file as existing CMS types:

```ts
export type FooterColumn = {
  heading: string;
  links: Array<{ label: string; href: string }>;
};

export type FooterSocialPlatform = "instagram" | "x" | "youtube" | "facebook" | "linkedin";

export type FooterPayload = {
  tagline: string;
  columns: FooterColumn[];
  social: Array<{ platform: FooterSocialPlatform; url: string }>;
  payment_icons: Array<{ image_url: string; alt: string }>;
  app_badges: {
    google_play_href?: string;
    google_play_image_url?: string;
    app_store_href?: string;
    app_store_image_url?: string;
  };
  legal: {
    copyright_text: string;
    privacy_href: string;
    terms_href: string;
    gst_text: string;
  };
};
```

The existing `CmsSection` discriminated union in `types.ts` is **not** extended with a `'footer'` variant. The home `CmsRenderer` only handles home-surface sections; the footer is rendered by its own component and reads its row independently.

---

## 5. Zod schema (`features/cms/schemas.ts`)

Added alongside `cmsSchemas`:

```ts
export const footerSchema: ZodSchema<FooterPayload> = z.object({
  tagline: z.string().min(1).max(400),
  columns: z.array(z.object({
    heading: z.string().min(1).max(60),
    links: z.array(z.object({
      label: z.string().min(1).max(60),
      href: hrefSchema,         // accepts "/path" or absolute URL
    })).max(20),
  })).max(8),
  social: z.array(z.object({
    platform: z.enum(["instagram", "x", "youtube", "facebook", "linkedin"]),
    url: z.string().url(),
  })).max(10),
  payment_icons: z.array(z.object({
    image_url: z.string().url(),
    alt: z.string().min(1).max(60),
  })).max(12),
  app_badges: z.object({
    google_play_href: z.string().url().optional(),
    google_play_image_url: z.string().url().optional(),
    app_store_href: z.string().url().optional(),
    app_store_image_url: z.string().url().optional(),
  }),
  legal: z.object({
    copyright_text: z.string().min(1).max(120),
    privacy_href: hrefSchema,
    terms_href: hrefSchema,
    gst_text: z.string().min(1).max(60),
  }),
});

// hrefSchema: union of absolute URL OR a path starting with "/"
// (same helper used by the home-CMS spec)
```

Length caps prevent runaway payloads; column/link maxes are generous but bounded.

---

## 6. Seed migration

New file: `lib/supabase/migrations/00X_footer_cms_seed.sql` (number assigned at implementation time, after the latest existing migration).

```sql
-- Idempotent: only inserts when no footer row exists yet.
insert into cms_sections (surface, kind, position, active, payload)
select
  'footer', 'footer', 0, true,
  $${
    "tagline": "India's marketplace for new and refurbished electronics. B2C, B2B, and agent-led sales — all on one platform.",
    "columns": [
      {"heading": "Shop", "links": [
        {"label": "All products", "href": "/products"},
        {"label": "Refurbished", "href": "/products?tag=refurbished"},
        {"label": "Flash sale", "href": "/products?tag=flash-sale"},
        {"label": "New arrivals", "href": "/products?sort=new"},
        {"label": "Brands", "href": "/products"}
      ]},
      {"heading": "B2B", "links": [
        {"label": "Bulk pricing", "href": "/b2b/products"},
        {"label": "MOQ products", "href": "/b2b/products"},
        {"label": "Become a buyer", "href": "/b2b/apply"},
        {"label": "Request quote", "href": "/b2b/apply"}
      ]},
      {"heading": "Sell", "links": [
        {"label": "Become a seller", "href": "/seller/apply"},
        {"label": "Seller dashboard", "href": "/seller/dashboard"},
        {"label": "Commission", "href": "/seller/apply"},
        {"label": "Logistics", "href": "/seller/apply"}
      ]},
      {"heading": "Help", "links": [
        {"label": "Contact", "href": "/"},
        {"label": "Returns", "href": "/"},
        {"label": "Shipping", "href": "/"},
        {"label": "Buyer protection", "href": "/"},
        {"label": "Track order", "href": "/account/orders"}
      ]},
      {"heading": "Company", "links": [
        {"label": "About", "href": "/"},
        {"label": "Careers", "href": "/"},
        {"label": "Press", "href": "/"},
        {"label": "Blog", "href": "/"}
      ]}
    ],
    "social": [],
    "payment_icons": [],
    "app_badges": {},
    "legal": {
      "copyright_text": "© 2026 Tweekart. All rights reserved.",
      "privacy_href": "/",
      "terms_href": "/",
      "gst_text": "GST · 29ABCDE1234F1Z5"
    }
  }$$::jsonb
where not exists (
  select 1 from cms_sections where surface = 'footer' and kind = 'footer'
);
```

The seed preserves today's *labels* but stubs hrefs that have no destination yet (Help and Company links all point to `/`). The admin can update them once those pages exist.

---

## 7. Read path

### 7.1 `getFooter()` in `features/cms/queries.ts`

```ts
import { DEFAULT_FOOTER } from "@/components/Footer.defaults";

export async function getFooter(): Promise<FooterPayload> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("payload")
    .eq("surface", "footer")
    .eq("kind", "footer")
    .maybeSingle();
  return (data?.payload as FooterPayload | undefined) ?? DEFAULT_FOOTER;
}
```

`maybeSingle()` returns `data: null` cleanly if the row is absent; the fallback ensures the site never renders an empty footer even if the seed migration fails or is reverted.

### 7.2 `DEFAULT_FOOTER` constant

New file: `components/Footer.defaults.ts`. Exports the same JSON shape as the seed, used as the in-process fallback. Keeping it in its own file (not inline in Footer.tsx) lets `queries.ts` import it without forcing a client/server boundary mismatch.

### 7.3 `components/Footer.tsx` rewrite

- Becomes `async` server component.
- Calls `getFooter()` at render time.
- Each card-area renders only if its data is non-empty:
  - `social`: hidden if `social.length === 0`.
  - `payment_icons`: hidden if `payment_icons.length === 0`.
  - `app_badges`: each badge hidden if its `image_url`/`href` is empty; container hidden if both badges are empty.
  - Tagline + columns + legal always render (legal always has content because schema requires it).
- Links use `next/link` for internal paths (those starting with `/`) and plain `<a>` for external URLs.

Visual layout matches the existing footer's grid (1.4fr + 5x 1fr equivalent), with the new social / payment / app-badges row rendered between the column grid and the legal row when present.

---

## 8. Admin page

### 8.1 Route & file

- `app/(admin)/admin/footer/page.tsx` — server component.
- Loads the current row via a thin `getFooterAdmin()` (or reuses `getFooter()` — the difference is purely caching control if needed).
- Renders `<FooterEditor initial={payload} />`.

### 8.2 `FooterEditor` (`features/admin/components/FooterEditor.tsx`)

Client component. One long vertical form divided into 6 cards:

| Card | Fields |
|---|---|
| **Brand** | `tagline` (textarea, 3 rows) |
| **Link columns** | Repeater of columns. Each: `heading` (text) + up/down/delete + nested repeater of `{label, href}` links + "Add link" button. "Add column" at bottom. |
| **Social icons** | Repeater of `{platform dropdown, url}`. Empty list = hidden in render. |
| **Payment icons** | Repeater of `{ImageInput, alt}`. |
| **App store badges** | Two sub-blocks: Google Play and App Store, each with `ImageInput` + `href`. Either side can be blank. |
| **Legal** | 2×2 grid: `copyright_text`, `privacy_href`, `terms_href`, `gst_text`. |

**Sticky header:** "Save" button (top-right of the page). Disabled until form state differs from `initial`. While saving, shows "Saving…". On success, brief "Saved" indicator + `router.refresh()` (the page re-reads).

**Validation:** zod-on-submit. Field errors render inline beneath each input. Network/server errors render as a single toast banner at the top of the page; form values stay intact.

### 8.3 `ImageInput` (`features/admin/components/ImageInput.tsx`)

Reused from / introduced for the home-CMS spec — implemented here since this spec ships first.

- Text input for URL (free paste).
- Adjacent "Browse" button → popover listing existing banners (passed in as a prop) as thumbnails; clicking fills the URL.
- Empty value is allowed (consumer decides whether empty = hidden).

Banner list comes from `listBanners()` (already used by `/admin/cms`); the admin footer page calls it server-side and passes the result down.

### 8.4 Navigation

Add a "Footer" link to whatever admin sidebar / nav lives in `(admin)/layout.tsx`, positioned next to "CMS".

---

## 9. API route

New file: `app/api/admin/footer/route.ts`. Single `PUT` handler.

**Request body:** `{ payload: FooterPayload }`.

**Behavior:**
1. `requireAdmin()` → 403 if not admin.
2. `footerSchema.safeParse(body.payload)` → 400 with `{ ok: false, fieldErrors }` on fail.
3. Read existing row (`cms_sections where surface='footer' and kind='footer'`) for audit `before`.
4. Upsert:
   - If row exists: update payload + updated_at.
   - If row doesn't exist (seed failed): insert with position 0, active true.
5. `writeAuditLog({ entity_type: "cms_section", entity_id: row.id, action: "footer_update", payload: { before, after } })`.
6. `revalidatePath("/", "layout")` — invalidates the layout cache so every route picks up the change.
7. Return `{ ok: true }`.

No POST/DELETE — the footer is a singleton.

---

## 10. Caching

- The Footer is rendered inside multiple layouts. After save, `revalidatePath("/", "layout")` purges the layout cache tree; the next request to any page re-renders the footer with new data.
- No `revalidate` exports are added to layouts that don't already have them — they stay as-is (dynamic where dynamic, ISR where ISR). The save-time revalidation handles freshness; we accept that other routes may see slightly stale data between saves and the next request, which is fine for a footer.

---

## 11. Error handling

| Surface | Behavior |
|---|---|
| Client validation fail | Inline field errors; save stays clickable for retry. |
| Server 400 | Merge `fieldErrors` from response into client error state; banner toast "Couldn't save — check the highlighted fields." |
| Network error | Banner toast "Couldn't save — try again"; values intact. |
| 403 (auth lapsed) | Banner toast "Session expired"; redirect to `/login`. |
| Render-time DB failure | `getFooter()` falls back to `DEFAULT_FOOTER` — site never blanks out the footer due to a DB hiccup. |

---

## 12. Security

- `requireAdmin()` is the authoritative gate on the PUT route; the `(admin)/layout.tsx` admin check is defense in depth for the page UI.
- Zod prevents arbitrary JSON from being written — only the strict `FooterPayload` shape is accepted.
- All rendered fields are plain text or URLs; nothing is rendered as HTML. No XSS surface added.
- `href` validation rejects `javascript:` URLs implicitly (zod URL/path schema).

---

## 13. Implementation order

1. `features/cms/types.ts` — add `FooterPayload` and helpers.
2. `features/cms/schemas.ts` — add `footerSchema` (and `hrefSchema` if not already extracted).
3. `components/Footer.defaults.ts` — `DEFAULT_FOOTER` constant matching today's content.
4. `lib/supabase/migrations/00X_footer_cms_seed.sql` — idempotent seed.
5. `features/cms/queries.ts` — add `getFooter()`.
6. Rewrite `components/Footer.tsx` to be async + read from DB + conditionally render new areas.
7. `features/admin/components/ImageInput.tsx` — URL + banner-library picker.
8. `features/admin/components/FooterEditor.tsx` — the form.
9. `app/api/admin/footer/route.ts` — PUT handler.
10. `app/(admin)/admin/footer/page.tsx` — page that loads payload + banners and mounts the editor.
11. Add "Footer" link in `(admin)/layout.tsx` sidebar.
12. Manual QA pass:
    - Run the seed migration in Supabase SQL Editor; confirm one row appears in `cms_sections`.
    - Visit `/admin/footer`; confirm fields prefill from the seeded row.
    - Edit each card area and save; confirm `audit_log` row appears with before/after.
    - Visit `/`, `/b2b`, `/seller/dashboard` etc.; confirm footer shows the updated content.
    - Empty out `social` and `payment_icons`; confirm those rows disappear from the rendered footer.
    - Save with an invalid URL in a link; confirm inline field error and no PUT round-trip succeeds.
