# Infrastructure config (applied manually, not by deploy)

These files document Cloudflare/R2 settings the app depends on. The deploy
pipeline does **not** apply them — set them once via the dashboard or wrangler.

## `r2-cors.json` — CORS policy for the public R2 bucket

Browser image uploads PUT bytes **directly** to R2 via a presigned URL
(`lib/r2.ts` → the `*/upload-url` routes). A cross-origin PUT triggers a CORS
preflight, so the public bucket (`tweekart-public`) must allow PUT/GET from the
app's origins. Without this, every browser upload fails the preflight with
`403 — CORS not configured for this bucket`, even though the server-side
round-trip works.

The app's R2 access key is scoped to object read/write only — it **cannot**
get or set bucket CORS (`AccessDenied`). Apply the policy with admin rights:

- **Dashboard:** R2 → `tweekart-public` → Settings → CORS Policy → Edit →
  paste the contents of `r2-cors.json`.
- **wrangler** (needs a Cloudflare API token with R2 admin):
  `npx wrangler r2 bucket cors put tweekart-public --file infra/r2-cors.json`

Update `AllowedOrigins` if the app's domains change. Drop `https://*.vercel.app`
if you don't need uploads to work on Vercel preview deployments.
