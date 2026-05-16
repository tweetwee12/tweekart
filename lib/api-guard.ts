import "server-only";
import { NextResponse } from "next/server";

// Standardized auth error responses for API routes. Keeps the wire shape
// consistent (`{ ok: false, reason }`) so the client can switch on `reason`
// without parsing free-text messages.
//
// The actual role checks live in features/{admin,seller,agent,b2b}/auth.ts —
// these helpers are just the response side.

export type GuardReason = string;

export function unauthorizedJSON(reason: GuardReason = "unauthenticated") {
  return NextResponse.json({ ok: false, reason }, { status: 401 });
}

export function forbiddenJSON(reason: GuardReason = "forbidden") {
  return NextResponse.json({ ok: false, reason }, { status: 403 });
}

// Map a guard's denial reason to the right HTTP status + body. Used like:
//   const auth = await requireB2BUser();
//   if (!auth.ok) return denyResponse(auth.reason);
export function denyResponse(reason: GuardReason) {
  if (reason === "unauthenticated") return unauthorizedJSON(reason);
  return forbiddenJSON(reason);
}
