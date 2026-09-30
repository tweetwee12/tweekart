import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Cloudflare R2 storage — S3-compatible API, SigV4, Node runtime.
//
// Two buckets, two trust levels:
//   - "public":  product images, CMS banners, branding. Served from the
//                bucket's public r2.dev URL / custom domain (R2_PUBLIC_BASE_URL).
//                Anyone with the URL can read.
//   - "private": B2B payment receipts and other financial / KYC documents.
//                NEVER exposed directly — callers get a short-lived presigned
//                GET URL via presignDownload(). No public access on this bucket.
//
// Uploads use presigned PUT URLs (presignUpload): the browser PUTs bytes
// straight to R2, so file bytes never pass through the Next.js function.
// putObject() is the server-side direct write, for bytes we generate ourselves.

const ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const PUBLIC_BUCKET = process.env.R2_PUBLIC_BUCKET;
const PRIVATE_BUCKET = process.env.R2_PRIVATE_BUCKET;
const PUBLIC_BASE_URL = process.env.R2_PUBLIC_BASE_URL; // e.g. https://pub-xxxx.r2.dev

export type R2Scope = "public" | "private";

export type R2PresignedUpload = {
  upload_url: string; // signed PUT URL — browser uploads here
  key: string;
  // For "public" scope only: the stable CDN URL to persist and render from.
  // null for "private" — private objects are read via presignDownload().
  public_url: string | null;
};

const UPLOAD_URL_TTL = 300; // 5 min — generous for a single PUT, short enough to limit abuse.
const DOWNLOAD_URL_TTL = 60; // 1 min — signed URLs are minted per click via the admin route.

// Allowlist of key prefixes that may ever be presigned for download. Anything
// outside this list is rejected so a future caller (or a path-traversal bug in
// a key-builder) can't accidentally hand out signed URLs for arbitrary objects.
// Keep in sync with the upload paths in the API routes.
export const PRIVATE_DOWNLOAD_PREFIXES = ["b2b-receipts/", "return-photos/"] as const;

function assertAllowedPrivateKey(key: string): void {
  // Reject traversal, absolute paths, and anything outside the allowlist.
  if (!key || key.includes("..") || key.startsWith("/")) {
    throw new Error("r2: invalid object key");
  }
  if (!PRIVATE_DOWNLOAD_PREFIXES.some(p => key.startsWith(p))) {
    throw new Error("r2: key not in private download allowlist");
  }
}

export function isR2Configured(): boolean {
  return Boolean(ACCOUNT_ID && ACCESS_KEY_ID && SECRET_ACCESS_KEY && PUBLIC_BUCKET && PRIVATE_BUCKET);
}

function bucketFor(scope: R2Scope): string {
  const bucket = scope === "public" ? PUBLIC_BUCKET : PRIVATE_BUCKET;
  if (!ACCOUNT_ID || !ACCESS_KEY_ID || !SECRET_ACCESS_KEY || !bucket) {
    throw new Error(
      "R2 is not configured — set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, " +
        "R2_PUBLIC_BUCKET and R2_PRIVATE_BUCKET."
    );
  }
  return bucket;
}

let _client: S3Client | null = null;
function client(): S3Client {
  if (_client) return _client;
  _client = new S3Client({
    region: "auto",
    endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: ACCESS_KEY_ID as string,
      secretAccessKey: SECRET_ACCESS_KEY as string
    },
    // Recent AWS SDK versions add x-amz-checksum / x-amz-sdk-checksum-algorithm
    // headers by default, which R2 rejects on presigned PUTs. Only send a
    // checksum when the operation actually requires one.
    requestChecksumCalculation: "WHEN_REQUIRED"
  });
  return _client;
}

// Stable public URL for a public-bucket object. Throws if the base URL isn't set —
// we never want to silently persist an unreachable URL.
export function publicAssetUrl(key: string): string {
  if (!PUBLIC_BASE_URL) {
    throw new Error("R2_PUBLIC_BASE_URL is not set — cannot build a public asset URL.");
  }
  return `${PUBLIC_BASE_URL.replace(/\/$/, "")}/${key}`;
}

// Issue a presigned PUT URL. The browser must PUT with the same Content-Type.
// Size is validated by the caller *before* presigning (presigned PUT can't cap size);
// the bucket should also have a sane object-size limit as defence in depth.
export async function presignUpload(
  scope: R2Scope,
  key: string,
  contentType: string
): Promise<R2PresignedUpload> {
  const bucket = bucketFor(scope);
  const cmd = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType });
  const upload_url = await getSignedUrl(client(), cmd, { expiresIn: UPLOAD_URL_TTL });
  return {
    upload_url,
    key,
    public_url: scope === "public" ? publicAssetUrl(key) : null
  };
}

// Short-lived signed GET URL for a private object (B2B receipts, KYC docs).
// Call this at request time — never persist the result. Keys are checked
// against PRIVATE_DOWNLOAD_PREFIXES so the function can't be used to mint
// URLs for objects outside the allowlist.
export async function presignDownload(key: string, expiresIn = DOWNLOAD_URL_TTL): Promise<string> {
  assertAllowedPrivateKey(key);
  const bucket = bucketFor("private");
  const cmd = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(client(), cmd, { expiresIn });
}

// Server-side direct write — for bytes we generate ourselves (not browser uploads).
// Public objects get an immutable cache header so the CDN can cache them forever.
export async function putObject(
  scope: R2Scope,
  key: string,
  bytes: Uint8Array,
  contentType: string
): Promise<{ key: string; public_url: string | null }> {
  const bucket = bucketFor(scope);
  await client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
      CacheControl:
        scope === "public" ? "public, max-age=31536000, immutable" : "private, no-store"
    })
  );
  return { key, public_url: scope === "public" ? publicAssetUrl(key) : null };
}

export async function deleteObject(scope: R2Scope, key: string): Promise<void> {
  const bucket = bucketFor(scope);
  await client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
