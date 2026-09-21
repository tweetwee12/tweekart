import "server-only";

/**
 * The end user's IP, as seen through Vercel's proxy.
 *
 * GSTN's taxpayer authentication requires an `ip-usr` header carrying the IP of
 * the person authenticating — it is part of their audit trail, and they reject
 * a malformed one. Our function's own address is not it, so it has to come off
 * the forwarded headers.
 *
 * `x-forwarded-for` is a chain, client first; on Vercel the leftmost entry is
 * the real client because their edge rewrites the header rather than appending
 * to whatever the caller sent. `x-real-ip` is the fallback.
 *
 * The literal default matters: GSTN wants a dotted quad, so an unknown address
 * has to degrade to one rather than an empty string, which would fail their
 * header validation and read as an outage instead of a missing header.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first && isIpv4(first)) return first;

  const real = req.headers.get("x-real-ip")?.trim();
  if (real && isIpv4(real)) return real;

  // An IPv6 client (or local dev, where neither header is set) has no dotted
  // quad to offer. 0.0.0.0 is the accepted stand-in.
  return "0.0.0.0";
}

function isIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}
