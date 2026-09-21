/**
 * Input rules for the no-login order tracking page (/track-order). Pure, so
 * they can be tested without a server.
 *
 * Order numbers are "TK-" + two 4-digit groups (place_order, migration 019).
 * People type them every which way — lower case, no dashes, spaces — so any
 * spelling of the same 8 digits is accepted.
 */
export function normalizeOrderNo(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^(?:TK)?(\d{4})(\d{4})$/.exec(s);
  return m ? `TK-${m[1]}-${m[2]}` : null;
}

/**
 * Best-effort attempt limiter, per server instance. The lookup already needs
 * both the order number and the delivery phone to match, so this only adds a
 * brake on someone hammering the form; it does not have to be exact.
 */
const attempts = new Map<string, number[]>();

export function allowAttempt(key: string, limit = 10, windowMs = 10 * 60 * 1000, now = Date.now()): boolean {
  const recent = (attempts.get(key) ?? []).filter(t => now - t < windowMs);
  if (recent.length >= limit) {
    attempts.set(key, recent);
    return false;
  }
  recent.push(now);
  attempts.set(key, recent);
  // Keep the map from growing without bound on a long-lived instance.
  if (attempts.size > 5000) {
    for (const [k, times] of attempts) if (times.every(t => now - t >= windowMs)) attempts.delete(k);
  }
  return true;
}
