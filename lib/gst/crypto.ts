import "server-only";
import crypto from "node:crypto";

/**
 * The cryptography GSTN's taxpayer authentication handshake requires.
 *
 * GSTN does not accept a plain OTP over TLS and call it a day. Every taxpayer
 * API call is wrapped in a scheme the portal fixes exactly:
 *
 *   1. We generate a random 256-bit AES key — the "app key" — per handshake.
 *   2. We send it to GSTN encrypted under their published RSA public key
 *      (RSA/ECB/PKCS1Padding), base64'd. This is the `app_key` field.
 *   3. GSTN texts the taxpayer an OTP. We send it back encrypted under the
 *      app key (AES-256/ECB/PKCS5Padding), base64'd.
 *   4. GSTN replies with an auth token and a `sek` — a session encryption key,
 *      itself encrypted under our app key. Decrypting it proves both sides
 *      shared the same app key, and the result encrypts subsequent calls.
 *
 * ECB is not our choice: the GST spec mandates it, and every GSP implements it
 * the same way. Each value encrypted here is a single short block (a six-digit
 * OTP, a 32-byte key), which is the one case where ECB's block-repetition
 * weakness has nothing to bite on.
 *
 * Node's defaults are wrong for two of these and silently so, which is why each
 * is pinned explicitly below:
 *   - publicEncrypt defaults to OAEP padding; GSTN rejects anything but PKCS1.
 *   - createCipheriv auto-pads with PKCS7, which is byte-identical to the
 *     PKCS5 the GST spec names (PKCS5 is PKCS7 at an 8-byte block); left on
 *     deliberately rather than padding by hand.
 */

const AES_ALGO = "aes-256-ecb";

/** A fresh 256-bit app key for one handshake. Base64 is how we carry it. */
export function generateAppKey(): string {
  return crypto.randomBytes(32).toString("base64");
}

/**
 * Encrypt the app key under GSTN's RSA public key for the `app_key` field.
 *
 * The RAW 32 key bytes are encrypted, not their base64 text — that is what the
 * GSTN spec and the GSP reference clients do. A GSP that wants the base64
 * string instead shows up as a decrypt failure on their side (typically
 * "AUTH158 / invalid app key") on the very first call, never as a subtle bug;
 * if you hit that, encrypt Buffer.from(appKeyB64, "utf8") here instead.
 */
export function encryptAppKey(appKeyB64: string, publicKeyPem: string): string {
  return crypto
    .publicEncrypt(
      { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_PADDING },
      Buffer.from(appKeyB64, "base64")
    )
    .toString("base64");
}

/** Encrypt the six-digit OTP under the app key for the `otp` field. */
export function encryptOtp(otp: string, appKeyB64: string): string {
  const cipher = crypto.createCipheriv(AES_ALGO, Buffer.from(appKeyB64, "base64"), null);
  return Buffer.concat([cipher.update(otp, "utf8"), cipher.final()]).toString("base64");
}

/**
 * Decrypt the session encryption key GSTN returns.
 *
 * Returns base64. A wrong app key surfaces here as a thrown decrypt error
 * rather than garbage, because the PKCS padding check fails — which is exactly
 * the signal we want: it means the handshake was not ours.
 */
export function decryptSek(sekB64: string, appKeyB64: string): string {
  const decipher = crypto.createDecipheriv(AES_ALGO, Buffer.from(appKeyB64, "base64"), null);
  return Buffer.concat([decipher.update(Buffer.from(sekB64, "base64")), decipher.final()]).toString("base64");
}

/**
 * A transaction id for the `txn` header. GSTN only requires it to be unique
 * per request and echoes it back, so it doubles as our audit handle for a
 * handshake — it is stored on both the session and the verified row.
 */
export function newTxnId(): string {
  return crypto.randomBytes(16).toString("hex");
}

/**
 * Normalise the RSA public key from an env var into PEM.
 *
 * Vercel's dashboard keeps real newlines, but a value pasted into a .env file
 * usually arrives with literal "\n", and a key handed over as bare base64 has
 * no armour at all. All three are accepted so a misformatted paste does not
 * read as a crypto failure at OTP time.
 */
export function normalizePublicKey(raw: string): string {
  const value = raw.trim().replace(/\\n/g, "\n");
  if (value.includes("BEGIN")) return value;
  const body = value.replace(/\s+/g, "").match(/.{1,64}/g)?.join("\n") ?? value;
  return `-----BEGIN PUBLIC KEY-----\n${body}\n-----END PUBLIC KEY-----`;
}
