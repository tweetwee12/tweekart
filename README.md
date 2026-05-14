# Tweekart App

Next.js 15 App Router storefront for the Tweekart multi-vendor electronics marketplace. Built on the design system in `../Tweekart Design System/`.

## Setup

```bash
npm install
cp .env.local.example .env.local   # fill in Supabase keys
npm run dev
```

## Routes implemented in this slice

- `/` — homepage (ISR 60s, CMS-driven sections)
- `/products` — listing with URL-shareable filters
- `/products/[slug]` — product detail page (404 if not approved/visible)
- `/api/products` — GET handler with filter params

## Assumed Supabase schema

See `lib/supabase/types.ts`. Tables: `products`, `cms_sections`, `categories`, `brands`, `reviews`.
