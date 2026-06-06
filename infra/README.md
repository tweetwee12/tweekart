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
get or set bucket CORS (`AccessDenied`). Apply the policy with account-level
admin rights (`wrangler login`, an admin API token, or the dashboard).

**Applied to `tweekart-public` on 2026-06-06** via wrangler. To re-apply or
update:

```bash
npx wrangler login   # one-time, account-level auth
CLOUDFLARE_ACCOUNT_ID=<R2_ACCOUNT_ID> \
  npx wrangler r2 bucket cors set tweekart-public --file infra/r2-cors.json --force
```

`r2-cors.json` is in wrangler's **R2-API format** (`{ "rules": [...] }`). The
Cloudflare **dashboard** CORS editor expects a different, S3-style shape, so
don't paste this file there verbatim — use the equivalent:

```json
[{ "AllowedOrigins": ["https://tweekart.com","https://www.tweekart.com","http://localhost:3000"],
   "AllowedMethods": ["GET","PUT"], "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
```

Update the origins in both if the app's domains change. Add Vercel preview
URLs (e.g. `https://*.vercel.app`) only if you need uploads on preview
deployments — note R2 may reject wildcard subdomains, so prefer exact hosts.

Verify with a CORS preflight (no auth needed): an `OPTIONS` to
`https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com/tweekart-public/<key>` with
`Origin: https://tweekart.com` + `Access-Control-Request-Method: PUT` should
return `204` with a matching `access-control-allow-origin`.
