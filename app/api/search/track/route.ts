import { NextResponse } from "next/server";
import { logSearchTerm } from "@/features/search/trending";

// POST /api/search/track { term, session_id? } — fire-and-forget search log
// that powers trending keywords. Always answers 204 (never breaks search).
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const term = String(body?.term ?? "");
  const sessionId = body?.session_id ? String(body.session_id) : null;
  await logSearchTerm(term, sessionId).catch(() => {});
  return new NextResponse(null, { status: 204 });
}
