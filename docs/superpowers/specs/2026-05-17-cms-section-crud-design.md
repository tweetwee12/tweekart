# CMS Section CRUD — Admin Authoring for Home Page Sections

**Date:** 2026-05-17
**Surface:** `/admin/cms` (extends existing `CmsSectionManager`)
**Goal:** Let admins create, edit, and delete any of the 8 existing home-page CMS section kinds (including a "New Arrivals" `product_row`) from the admin panel, with kind-specific validated forms.

---

## 1. Background

The home page (`app/(store)/page.tsx`) is rendered by `CmsRenderer` from rows in the `cms_sections` table. Eight section kinds already exist with full renderers and types: `hero`, `category_strip`, `product_row`, `flash_sale`, `brand_spotlight`, `testimonials`, `service_highlights`, `dual_banner`. The renderer for `product_row` already supports `tag: "new-arrivals"` (sorts products by `created_at desc`).

The admin page (`app/(admin)/admin/cms/page.tsx`) currently exposes only reorder and visibility-toggle via `CmsSectionManager` + `PUT /api/admin/cms/sections`. There is **no UI to create, edit payloads of, or delete sections** — those are SQL-only today.

This spec adds full CRUD without changing the existing reorder/toggle flow.

---

## 2. Scope

**In scope**
- Create, edit, and delete sections of all 8 existing kinds via `/admin/cms`.
- Kind-specific structured forms (no raw JSON editor).
- Server-side payload validation via shared zod schemas.
- Audit logging for create / update / delete.
- ISR revalidation of `/` on every mutation.

**Out of scope**
- New section kinds beyond the existing 8.
- Image uploads from this flow (curators paste a URL or pick from the existing Banner library).
- Rich-text editing.
- Drag-and-drop reordering of repeater items (use up/down buttons, matching the existing section-list UX).
- Surfaces other than `home`.
- Soft delete / archive.

---

## 3. Architecture

```
app/(admin)/admin/cms/page.tsx      (unchanged shape — still renders CmsSectionManager)
  └─ CmsSectionManager (extended)
       ├─ existing: reorder + visibility toggle
       ├─ NEW: "Add section" button (header)
       ├─ NEW: per-row "Edit" + "Delete" buttons
       └─ NEW: <SectionEditor> modal (opens for add OR edit)
              └─ per-kind <FooForm> from forms.ts registry

features/cms/
  ├─ types.ts            (existing — unchanged)
  └─ schemas.ts          (NEW — zod schema per kind, single source of truth)

features/admin/components/cms-forms/   (NEW directory)
  ├─ SectionEditor.tsx      (modal shell, kind picker for create, dispatch to form)
  ├─ forms.ts               (registry: kind -> form component)
  ├─ ImageInput.tsx         (URL field + banner-library picker)
  ├─ HeroForm.tsx
  ├─ CategoryStripForm.tsx
  ├─ ProductRowForm.tsx
  ├─ FlashSaleForm.tsx
  ├─ BrandSpotlightForm.tsx
  ├─ TestimonialsForm.tsx
  ├─ ServiceHighlightsForm.tsx
  └─ DualBannerForm.tsx

app/api/admin/cms/sections/
  ├─ route.ts               (existing PUT — unchanged; NEW POST added here)
  └─ [id]/route.ts          (NEW — PATCH + DELETE)
```

**Note:** `hero` and the hero-carousel variant share one form (toggle "Carousel mode" to swap fields), matching the existing `HeroPayload` type where `slides[]` overrides the single-image fields.

---

## 4. Data model

**No DB migration required.** `cms_sections` already has the needed columns: `id, surface, kind, position, active, payload (jsonb), updated_at, created_at`.

Constraint already enforced by the renderer's discriminated union in `features/cms/types.ts:66-74` — server-side validation in this spec maps to the same shapes.

---

## 5. Zod schemas (`features/cms/schemas.ts`)

One schema per kind, exported as:

```ts
export const cmsSchemas: Record<CmsKind, ZodSchema> = {
  hero: heroSchema,
  category_strip: categoryStripSchema,
  product_row: productRowSchema,
  flash_sale: flashSaleSchema,
  brand_spotlight: brandSpotlightSchema,
  testimonials: testimonialsSchema,
  service_highlights: serviceHighlightsSchema,
  dual_banner: dualBannerSchema,
};
```

Each schema mirrors the existing type in `features/cms/types.ts`:

| Kind | Required | Optional | Notes |
|---|---|---|---|
| `hero` | (none required by itself) | eyebrow, title, title_accent, subtitle, cta_label, cta_href, secondary_label, secondary_href, media_kind (`image`/`video`), media_url, poster_url, slides[] | At least one of `media_url` OR `slides[].length >= 1` must be present (refined at parse time) |
| `category_strip` | cards[] (min 1) | — | Each card: slug, name, icon, href required; image_url optional |
| `product_row` | title, tag (`refurbished` \| `new-arrivals`) | eyebrow, view_all_href | |
| `flash_sale` | title | eyebrow, view_all_href, end_date (ISO datetime) | |
| `brand_spotlight` | title, brands[] (min 1) | — | Each brand: name, logo_url, href |
| `testimonials` | title, items[] (min 1) | — | rating 1–5 if present |
| `service_highlights` | items[] (min 1) | — | Each: icon, title, subtitle |
| `dual_banner` | banners[] (exactly 2) | — | Each: image_url, href; alt optional |

URL fields use `z.string().url()` where the value is expected to be absolute. Path-style fields (`view_all_href`, `cta_href`) accept either a full URL or a path beginning with `/`.

---

## 6. UI — `CmsSectionManager` extensions

The existing component keeps its current list, reorder controls, position inputs, visibility checkboxes, and "Save order" button. Three additions:

1. **Header button:** "Add section" (left of "Save order"). Click → opens `<SectionEditor mode="create" surface={surface} onSaved={refresh} />`.
2. **Per-row trailing buttons:** "Edit" (opens `<SectionEditor mode="edit" section={row} />`) and "Delete" (opens inline confirm, then DELETE).
3. **Inline delete confirm:** A small overlay on the row — "Delete this `<kind>` section? This cannot be undone." with Cancel / Delete buttons. No separate modal.

Visual styling matches existing buttons (`text-[13px] font-bold`, orange primary, ink-200 secondary).

---

## 7. `SectionEditor` modal

A single modal used for both create and edit:

- **Header:** "New section" or "Edit `<kind>` section".
- **Kind picker:** dropdown showing all 8 kinds, **shown only in create mode**. In edit mode the kind is locked (rationale: changing kind = different payload shape; if the curator wants a different kind they delete and create).
- **Body:** dynamically renders `forms[kind]` from the registry. Each form receives `value`, `onChange`, and `errors`.
- **Footer:** "Cancel" + "Save". Save is disabled while pending. Top-of-modal toast slot for server errors.

State management: local React state. On submit, `safeParse(payload)` client-side first; if it fails, render field errors inline. If it passes, POST/PATCH; server response may still return field errors (e.g., if URLs fail server-side checks) which are merged into the same error state.

---

## 8. `ImageInput` component

Used by every form that accepts an image URL (`media_url`, `poster_url`, image cards, logos, banners).

- Text input for URL (free paste).
- Adjacent "Browse" button → opens a small popover listing the existing `listBanners()` results as thumbnails; click a thumbnail to fill the input.
- The page already loads `banners` server-side (`page.tsx:8`); pass them down via context or a prop so the picker doesn't re-fetch.

No upload UI in v1. If the curator needs a fresh asset, they upload it via the existing BannerManager first, then pick it here.

---

## 9. API routes

All routes use `requireAdmin()` and `writeAuditLog()` (existing utilities from `features/admin/auth.ts` and `features/admin/audit.ts`). On every mutation, the route calls `revalidatePath("/")` so home-page changes are visible within seconds rather than waiting up to 60s for ISR.

### 9.1 `POST /api/admin/cms/sections`

Add a new handler to the existing `app/api/admin/cms/sections/route.ts` (alongside the current PUT).

**Request body:**
```ts
{ surface: string, kind: CmsKind, payload: unknown, active?: boolean }
```

**Behavior:**
1. `requireAdmin()` → 403 if not admin.
2. Validate `kind` is one of the 8 known kinds → 400 if not.
3. `cmsSchemas[kind].safeParse(payload)` → 400 with `fieldErrors` if it fails.
4. Compute next position: `select max(position) from cms_sections where surface = $1` → `nextPos = (max ?? -1) + 1`.
5. Insert `{ surface, kind, position: nextPos, active: active ?? true, payload }`.
6. `writeAuditLog({ entity_type: "cms_section", entity_id: newRow.id, action: "cms_create", payload: { surface, kind } })`.
7. `revalidatePath("/")` if surface === "home".
8. Return `{ ok: true, section: newRow }`.

### 9.2 `PATCH /api/admin/cms/sections/[id]`

New file: `app/api/admin/cms/sections/[id]/route.ts`.

**Request body:**
```ts
{ payload?: unknown, active?: boolean }
```

(Both optional. Position is not edited here — reorder still goes through the bulk PUT.)

**Behavior:**
1. `requireAdmin()` → 403 if not admin.
2. Read existing row by id → 404 if missing. Capture `before` snapshot.
3. If `payload` provided: validate via `cmsSchemas[existing.kind].safeParse(payload)` → 400 on fail.
4. Update only the provided fields, plus `updated_at: now()`.
5. `writeAuditLog({ entity_type: "cms_section", entity_id: id, action: "cms_update", payload: { before, after } })`.
6. `revalidatePath("/")` if surface === "home".
7. Return `{ ok: true, section: updatedRow }`.

### 9.3 `DELETE /api/admin/cms/sections/[id]`

Same file as PATCH.

**Behavior:**
1. `requireAdmin()` → 403 if not admin.
2. Read existing row by id → 404 if missing. Capture for audit.
3. `delete from cms_sections where id = $1`.
4. `writeAuditLog({ entity_type: "cms_section", entity_id: id, action: "cms_delete", payload: { kind: row.kind, surface: row.surface, payload: row.payload } })`.
5. `revalidatePath("/")` if surface === "home".
6. Return `{ ok: true }`.

Hard delete is acceptable because: (a) audit log preserves the full payload for forensic recovery; (b) there are no foreign-key dependents on `cms_sections.id`; (c) the existing "hide via active=false" toggle already serves the soft-delete use case.

---

## 10. Error handling

| Surface | Behavior |
|---|---|
| Client field validation (zod fail) | Errors rendered next to each field; submit button stays enabled (re-submit re-validates). |
| Server validation (zod fail) | 400 with `{ ok: false, fieldErrors }`; merged into client error state; modal stays open. |
| Network error | Toast at top of modal ("Couldn't save — try again"); values intact. |
| 403 (auth lapsed) | Toast "Session expired"; redirect to `/login`. |
| 404 (edit/delete of vanished row) | Toast "Section no longer exists"; close modal; `router.refresh()`. |

---

## 11. Caching & revalidation

- The home page uses `export const revalidate = 60` (`app/(store)/page.tsx:5`).
- Every mutation route calls `revalidatePath("/")` so curators see changes within seconds.
- The existing reorder PUT should also call `revalidatePath("/")`; verify during implementation and add it if missing. (This is a pre-existing gap, not new scope, but trivial to fix in the same PR.)

---

## 12. Security

- All three new routes gated by `requireAdmin()` server-side, matching the existing PUT.
- The `(admin)/layout.tsx` admin check provides defense in depth for the page UI; the API check is the authoritative gate.
- Zod validation prevents arbitrary JSON from being written to `payload` — only shapes that match a known kind are accepted.
- No raw HTML is rendered from payloads anywhere (CMS components use plain text + image URLs), so there's no XSS surface added by this feature.

---

## 13. Out-of-band: New Arrivals row

Once this ships, adding the original-ask "New Arrivals row" is a curator action, not a code change: Admin → CMS → Add section → Kind = `product_row` → Title "New Arrivals" → Tag = `new-arrivals` → View-all `/products?sort=new` → Save.

---

## 14. Implementation order (for the plan)

1. `features/cms/schemas.ts` — zod schemas for all 8 kinds.
2. `app/api/admin/cms/sections/[id]/route.ts` — PATCH + DELETE.
3. Extend `app/api/admin/cms/sections/route.ts` with POST.
4. `features/admin/components/cms-forms/` — ImageInput, then the 8 form components, then SectionEditor + registry.
5. Extend `CmsSectionManager` with Add/Edit/Delete buttons and modal wiring.
6. Manual QA: create one section of each kind, edit each, delete each; verify audit log; verify home page revalidates.
