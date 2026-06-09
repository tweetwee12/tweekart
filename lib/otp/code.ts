import crypto from "node:crypto";

// Crypto-strength 6-digit OTP. Uses rejection sampling so the distribution is
// uniform across 000000–999999 (no modulo bias).
export function generateOtpCode(): string {
  let n: number;
  do {
    n = crypto.randomBytes(4).readUInt32BE(0);
  } while (n >= 4_294_000_000); // largest multiple of 1e6 under 2^32
  return String(n % 1_000_000).padStart(6, "0");
}

// HMAC-SHA256 of the code under a server secret. We store only this hash, never
// the plaintext code.
export function hashOtpCode(code: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(code).digest("hex");
}

// Constant-time comparison of a candidate code against a stored hash.
export function verifyOtpHash(candidate: string, storedHash: string, secret: string): boolean {
  const expected = hashOtpCode(candidate, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
